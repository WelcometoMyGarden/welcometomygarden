<script lang="ts">
  // Stripped-down version of GardenDrawer
  import { tick } from 'svelte';
  import { scale } from 'svelte/transition';
  import { _, locale } from 'svelte-i18n';
  import { user } from '$lib/stores/auth';
  import { clickOutside, swipeToClose } from '$lib/attachments';
  import { Text, Button, Progress, Icon, DragHandle } from '../UI';
  import routes from '$lib/routes';
  import type { Meetup } from './MeetupLayer.svelte';
  import createUrl from '$lib/util/create-url';
  import Img from '@zerodevx/svelte-img';
  import meetupImg from '$lib/assets/wtmg-meetup.png?as=run';
  import { coerceToMainLanguage } from '$lib/util/get-browser-lang';
  import { crossIcon } from '$lib/images/icons';
  import { coercedLocale } from '$lib/stores/app';
  import { lr } from '$lib/util/translation-helpers';
  import type { ClickOutsideEvent } from '$lib/attachments/click-outside';

  interface Props {
    meetup?: Meetup | null;
    onclose: () => void;
  }

  let { meetup = null, onclose }: Props = $props();

  let drawerElement: HTMLElement | undefined = $state();

  let isSelected = $derived(!!meetup);

  // When a swipe-down is committed, the swipeToClose attachment (animateOut:
  // false) leaves the drawer at the finger's offset via an inline transform and
  // calls `onclose`. Once that deselects the meetup, the drawer gains `.hidden`
  // — so we drop the leftover inline transform here, letting the `.hidden` CSS
  // transition slide the drawer the rest of the way down (and keeping it from
  // being stranded off-screen on the next open). See GardenDrawer for details.
  $effect(() => {
    if (!isSelected && drawerElement) {
      drawerElement.style.transition = '';
      drawerElement.style.transform = '';
    }
  });
  let photoWrapper: HTMLElement | undefined = $state();
  let isShowingMagnifiedPhoto = $state(false);
  let isGettingMagnifiedPhoto = $state(false);
  const magnifyPhoto = async () => {
    isGettingMagnifiedPhoto = true;
    isShowingMagnifiedPhoto = true;
    isGettingMagnifiedPhoto = false;
    // See https://stackoverflow.com/a/60112649
    await tick();
    photoWrapper?.focus();
  };

  // Force the UK date format for English (day before month, no comma), so the
  // title reads e.g. "Saturday 24 October" rather than "Saturday, October 24".
  let meetupDateStr = $derived(
    Intl.DateTimeFormat($coercedLocale === 'en' ? 'en-GB' : $coercedLocale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    }).format(meetup?.date)
  );

  const handleClickOutsideDrawer = (event: ClickOutsideEvent) => {
    const { clickEvent } = event.detail;
    // If the drawer is not open, don't try to close it
    // (this might mess with focus elsewhere on the page)
    if (!isSelected) {
      return;
    }
    // If closing maginified photo view, don't close drawer
    if (isShowingMagnifiedPhoto && photoWrapper?.contains(clickEvent.target as Node | null)) {
      return;
    }
    // If showing/hiding trails, don't close drawer
    else if (
      (clickEvent.target instanceof HTMLInputElement && clickEvent.target.type == 'checkbox') ||
      (clickEvent.target instanceof HTMLElement && clickEvent.target.tagName == 'LABEL')
    ) {
      return;
    } else if (drawerElement && !drawerElement.contains(clickEvent.target as Node | null)) {
      onclose();
    }
  };
</script>

<Progress active={isGettingMagnifiedPhoto} />
{#if isShowingMagnifiedPhoto && !isGettingMagnifiedPhoto}
  <button
    class="magnified-photo-wrapper"
    transition:scale
    bind:this={photoWrapper}
    onclick={() => {
      isShowingMagnifiedPhoto = false;
    }}
    onkeypress={(e) => {
      // keypress handler to satisfy svelte linter for a11y
      switch (e.key) {
        case 'Enter':
        // Don't do anything: the onclick will also be called when Enter is pressed
      }
    }}
  >
    <div class="magnified-photo">
      <Img class="meetup-img" src={meetupImg} alt="Invitational poster for a WTMG meetup" />
    </div>
  </button>
{/if}

<div
  class="drawer"
  class:hidden={!isSelected}
  bind:this={drawerElement}
  {@attach clickOutside}
  {@attach swipeToClose(() => ({ onClose: onclose, animateOut: false }))}
  onclickoutside={handleClickOutsideDrawer}
>
  <DragHandle />
  {#if isSelected}
    <section class="main">
      <header>
        <div class="mb-l garden-title">
          <Text weight="w600" size="l" class="garden-title-text">
            WTMG meetup - {meetupDateStr}
          </Text>
          <div class="top-buttons">
            <button class="close-button" onclick={onclose} data-swipe-ignore>
              <Icon icon={crossIcon} />
            </button>
          </div>
        </div>
        <button onclick={magnifyPhoto} class="mb-l button-container image-wrapper">
          <Img class="meetup-img" src={meetupImg} alt="Invitational poster for a WTMG meetup" />
        </button>
      </header>
      <div class="drawer-content-area">
        <div class="description">
          <p>
            {$_('map.meetups.description', {
              values: {
                location: $_(`map.meetups.cities.${meetup?.place}`),
                date: meetupDateStr
              }
            })}
          </p>
        </div>
      </div>
      <footer class="footer mt-m">
        {#if $user}
          <Button
            href={createUrl(
              `${meetup?.registrationLink}/${coerceToMainLanguage($locale || undefined)}`,
              {
                wtmg: $user.id,
                traveller: $user.superfan ?? 'false',
                host: !!$user.garden,
                ref: 'map'
              }
            )}
            target="_blank"
            fullWidth
            gardenStyle
          >
            {$_('map.meetups.btn-register')}
          </Button>
        {:else}
          <p class="cta-hint">
            {@html $_('map.meetups.no-account', {
              values: {
                signInLink: `<a class='link' href=${$lr(routes.SIGN_IN)}>${$_(
                  'garden.drawer.guest.sign-link-text'
                )}</a>`
              }
            })}
          </p>
        {/if}
      </footer>
    </section>
  {/if}
</div>

<style>
  .drawer {
    /* The drag handle is only for the bottom-sheet on mobile */
    --drag-handle-display: none;
    display: flex;
    flex-direction: column;
    position: absolute;
    font-family: var(--fonts-copy);
    top: 50%;
    right: 0;
    background-color: white;
    width: 38rem;
    max-height: 80%;
    z-index: 200;
    padding: 3rem 2rem 0;
    box-shadow: 0px 4px 10px rgba(0, 0, 0, 0.05);
    border-top-left-radius: 1rem;
    border-bottom-left-radius: 1rem;
    transform: translateY(-50%);
    transition: right 250ms;
  }

  .drawer.hidden {
    right: -38rem;
    min-height: 30rem;
  }

  .main {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  .drawer-content-area {
    overflow-y: auto;
  }

  .top-buttons {
    display: flex;
    align-items: center;
    justify-content: right;
  }
  .top-buttons button {
    background: none;
    border: none;
    margin-left: 1rem;
    padding: 5px;
  }

  .garden-title {
    margin-bottom: 0;
  }
  .garden-title .top-buttons > button:hover {
    cursor: pointer;
    background-color: var(--color-gray-bg);
  }
  .garden-title .top-buttons > button:active {
    background-color: var(--color-gray);
  }

  .top-buttons button.close-button {
    display: none;
    align-items: center;
    justify-content: center;
    background: var(--color-gray-bg);
    border-radius: 50%;
  }
  .top-buttons button.close-button :global(i) {
    width: 2rem;
    height: 2rem;
  }
  .top-buttons button.close-button:hover {
    background: var(--color-gray);
  }

  .garden-title {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  .footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin: 2rem 0;
  }

  .image-wrapper {
    width: 6rem;
    height: 6rem;
    background-color: var(--color-beige);
    border-radius: 1rem;
    margin-bottom: 2rem;
    margin-top: 1.4rem;
  }

  .image-wrapper:hover {
    cursor: zoom-in;
  }

  .image-wrapper :global(.meetup-img) {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 1rem;
  }

  @media screen and (max-height: 800px) {
    .drawer {
      max-height: 70%;
    }

    .drawer :global(.mb-l) {
      margin-bottom: 0.4rem;
    }
  }

  @media screen and (max-width: 700px) {
    header {
      /* Entire header area is a swipe target on mobile */
      touch-action: none;
    }

    .drawer {
      /* Show the drag handle and let it provide the top spacing (the drawer
         itself has no top padding below); margins bridge the gap to the header */
      --drag-handle-display: block;
      --drag-handle-margin: 1.5rem auto 1rem;
      /* Top padding is handled by the drag handle above the header */
      padding: 0 2rem;
      min-height: auto;
      max-height: calc(var(--vh, 1vh) * 70);
      top: auto;
      right: auto;
      bottom: 0;
      transform: none;
      width: 100%;
      border-top-right-radius: 2rem;
      border-top-left-radius: 2rem;
      border-bottom-right-radius: 0;
      border-bottom-left-radius: 0;
      transition: transform 250ms;
    }
    /* No coarse pointer anywhere: we're confident there's no touch screen, so
     hide the handle, and reintroduce the padding */
    @media not all and (any-pointer: coarse) {
      .drawer {
        padding: 2rem;
      }
    }
    .drawer.hidden {
      right: 0;
      transform: translateY(100rem);
    }

    .drawer-content-area {
      margin-top: 0.6rem;
    }

    .image-wrapper {
      margin-top: 0.5rem;
      margin-bottom: 0;
    }

    .drawer :global(.mb-l) {
      margin-bottom: 0.4rem;
    }

    .top-buttons button.close-button {
      display: flex;
    }
    .top-buttons button.close-button :global(i) {
      width: 2.2rem;
      height: 2.2rem;
    }
  }

  .description {
    max-width: 45rem;
    word-wrap: break-word;
  }

  .magnified-photo-wrapper {
    width: 100vw;
    height: calc(var(--vh, 1vh) * 100);
    left: 0;
    top: 0;
    background-color: rgba(0, 0, 0, 0.6);
    position: fixed;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .magnified-photo {
    max-width: 192rem;
    max-height: calc(var(--vh, 1vh) * 60);
    width: auto;
    height: calc(var(--vh, 1vh) * 80);
  }

  .magnified-photo :global(img) {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .cta-hint {
    text-align: center;
    margin-bottom: 1rem;
    font-size: 1.4rem;
  }
</style>
