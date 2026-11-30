<script lang="ts" module>
  import type { Garden } from '$lib/types/Garden';

  /**
   * Sent by the route planner iframe to request the details of a garden that are not part of
   * the `gardens` in the data updates, like its description.
   */
  type GardenDetailsRequest = {
    type: 'get-garden-details';
    gardenId: string;
  };

  /** The garden fields that are exposed to the route planner iframe. */
  type RoutePlannerGardenDetails = Pick<
    Garden,
    'id' | 'description' | 'location' | 'facilities' | 'photo'
  >;

  /**
   * The reply to a {@link GardenDetailsRequest}.
   *
   * `garden` is `null` when the garden doesn't exist or isn't listed, or when loading it
   * failed; in the last case, `error` is set.
   */
  type GardenDetailsResponse = {
    type: 'garden-details';
    gardenId: string;
    garden: RoutePlannerGardenDetails | null;
    error?: string;
  };

  const isGardenDetailsRequest = (data: unknown): data is GardenDetailsRequest =>
    typeof data === 'object' &&
    data !== null &&
    (data as GardenDetailsRequest).type === 'get-garden-details' &&
    typeof (data as GardenDetailsRequest).gardenId === 'string' &&
    (data as GardenDetailsRequest).gardenId !== '';
</script>

<script lang="ts">
  import { getAllListedGardens, getGarden } from '$lib/api/garden';
  import { hasGardenDetails } from '$lib/types/Garden';
  import MembershipModal from '$lib/components/Membership/MembershipModal.svelte';
  import { appHasLoaded } from '$lib/stores/app';
  import { resolveOnUserLoaded, user } from '$lib/stores/auth';
  import { allListedGardens } from '$lib/stores/garden';
  import { onDestroy, onMount } from 'svelte';
  import { derived, type Readable } from 'svelte/store';
  import LoginModal from './LoginModal.svelte';
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import { t, locale } from 'svelte-i18n';
  import trackEvent from '$lib/util/track-plausible';
  import { PlausibleEvent } from '$lib/types/Plausible';
  import { browser } from '$app/environment';
  import { coerceToMainLanguage } from '$lib/util/get-browser-lang';
  import { lr } from '$lib/util/translation-helpers';
  import routes, { getBaseRouteIn } from '$lib/routes';
  import logger from '$lib/util/logger';
  import { isNative } from '$lib/util/uaInfo';

  let gardenUnsubscriber: () => void;

  let continueUrl = $state('/routeplanner');
  let showMembershipModal = $state(false);
  let showLoginModal = $state(false);

  const combinedStore = derived([allListedGardens, user], ([_gardens, _user]) => ({
    gardens: _gardens,
    savedGardens: _user?.savedGardens ?? [],
    member: !!_user?.superfan,
    userId: _user?.id ?? null,
    isNative: isNative
  }));

  let iframe: HTMLIFrameElement | undefined = $state();

  const sendDataUpdate = (
    data: typeof combinedStore extends Readable<infer D> ? D : never,
    attempts = 0
  ) => {
    logger.log('new data update');
    if (attempts > 2) {
      logger.log('too many attempts to send to a non-existent iframe');
      return;
    }
    if (!iframe) {
      // infinite recursion danger
      logger.log('postponing data send');
      setTimeout(() => sendDataUpdate(data, attempts + 1), 200);
      return;
    }
    iframe.contentWindow?.postMessage(data, import.meta.env.VITE_ROUTEPLANNER_HOST);
  };

  function onload() {
    gardenUnsubscriber = combinedStore.subscribe(sendDataUpdate);
  }

  /**
   * The `gardens` sent to the iframe mostly don't carry their details (see `MapGarden`),
   * so the iframe requests them per garden, e.g. when a garden is clicked.
   */
  const replyWithGardenDetails = async (source: MessageEventSource, gardenId: string) => {
    const reply = (response: Omit<GardenDetailsResponse, 'type' | 'gardenId'>) =>
      (source as Window).postMessage(
        { type: 'garden-details', gardenId, ...response } satisfies GardenDetailsResponse,
        import.meta.env.VITE_ROUTEPLANNER_HOST
      );

    try {
      const known = $allListedGardens.find((g) => g.id === gardenId);
      const garden = known && hasGardenDetails(known) ? known : await getGarden(gardenId);
      if (!garden) {
        reply({ garden: null });
        return;
      }
      const { id, description, location, facilities, photo } = garden;
      reply({ garden: { id, description, location, facilities, photo } });
    } catch (e) {
      logger.error(`Loading the details of garden ${gardenId} for the route planner failed`, e);
      reply({ garden: null, error: e instanceof Error ? e.message : String(e) });
    }
  };

  const onMessage = async (event: MessageEvent) => {
    logger.log('wtmg: new event!', event);
    if (event.origin !== import.meta.env.VITE_ROUTEPLANNER_HOST) return;
    if (event.data === 'ready') {
      // No action needed: the iframe is ready.
    } else if (event.data === 'login-member') {
      await resolveOnUserLoaded();
      if ($user && !$user.superfan) {
        const { hash, search } = page.url;
        continueUrl = `/routeplanner${search}${hash}`;
      }
      showLoginModal = true;
    } else if (event.data === 'native-nav-back') {
      goto($lr(routes.HOME));
    } else if (isGardenDetailsRequest(event.data)) {
      if (event.source) replyWithGardenDetails(event.source, event.data.gardenId);
    } else if (typeof event.data !== 'string' && event.data != null) {
      if (event.data.type === 'hash-update' && event.data.hash !== '') {
        // Using goto and not replaceState, because https://github.com/sveltejs/kit/issues/10661
        goto($lr(`/routeplanner${event.data.hash}`), { keepFocus: true, replaceState: true });
      }
    }
  };

  onMount(async () => {
    logger.log('Mounting');
    // Load gardens in the background
    getAllListedGardens();

    await resolveOnUserLoaded();

    // Start sending messages when the scripts have loaded
    if (!iframe?.contentWindow) {
      logger.error('iframe not loaded yet in onmount');
    } else {
      iframe.contentWindow?.addEventListener('load', () => {
        logger.log('iframe domcontentloaded');
      });
    }

    window.addEventListener('message', onMessage, false);
  });

  afterNavigate(async (navigation) => {
    // It is possible that we return here after coming from /login
    // onMount is not called
    if (
      !navigation.to?.route?.id ||
      getBaseRouteIn(navigation.to?.route?.id) !== routes.ROUTE_PLANNER
    ) {
      return;
    }
    // This URL parameter tells that we should show the membership modal if needed
    if (page.url.searchParams.get('m') === '1') {
      // Make sure the user is loaded first
      await resolveOnUserLoaded();
      if ($user?.superfan) {
        return;
      }
      showMembershipModal = true;
      trackEvent(PlausibleEvent.OPEN_MEMBERSHIP_MODAL, {
        source: 'routeplanner'
      });
      // Remove the URL param
      const { searchParams, hash } = page.url;
      searchParams.delete('m');
      // Using goto and not replaceState, because https://github.com/sveltejs/kit/issues/10661
      goto(`/routeplanner?${searchParams.toString()}${hash}`, {
        keepFocus: true,
        replaceState: true
      });
    }
  });

  onDestroy(() => {
    if (gardenUnsubscriber) {
      gardenUnsubscriber();
    }
    if (browser) window.removeEventListener('message', onMessage, false);
  });

  function injectParams(params: URLSearchParams) {
    const cloned = new URLSearchParams(params);

    // Insert a main language lng parameter, but only if one was not explicitly provided.
    // This is to avoid issues with a half-translated brouter-web, since our modifications
    // are at the moment only made in en/fr/nl.
    if (!cloned.has('lng')) {
      cloned.set('lng', coerceToMainLanguage($locale));
    }
    return cloned;
  }
</script>

<svelte:head>
  <title>{$t('footer.links.route-planner.title')} | {$t('generics.wtmg.explicit')}</title>
</svelte:head>

{#if browser}
  <!-- Guard access to page.url based on browser env -->
  <iframe
    bind:this={iframe}
    title="WTMG Route Planner"
    src={`${import.meta.env.VITE_ROUTEPLANNER_HOST}?${injectParams(page.url.searchParams).toString()}${page.url.hash}`}
    frameborder="0"
    {onload}
  ></iframe>
{/if}

{#if $appHasLoaded}
  <MembershipModal bind:show={showMembershipModal} {continueUrl} />
  <LoginModal bind:show={showLoginModal} bind:showMembershipModal />
{/if}

<style>
  iframe {
    width: 100%;
    height: 100%;
  }

  :global(body div.app.active-routeplanner) {
    --height-mobile-nav: 0rem !important;
  }
</style>
