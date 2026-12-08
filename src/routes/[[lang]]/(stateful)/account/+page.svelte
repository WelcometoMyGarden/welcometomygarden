<script lang="ts">
  import { _ } from 'svelte-i18n';
  import { goto } from '$lib/util/navigate';
  import notify from '$lib/stores/notification';
  import { updateMailPreferences } from '$lib/api/user';
  import { resendAccountVerification } from '$lib/api/auth';
  import { user } from '$lib/stores/auth';
  import { updatingMailPreferences } from '$lib/stores/user';
  import { Avatar, Icon, Button } from '$lib/components/UI';
  import AccountDeletionModal from './AccountDeletionModal.svelte';
  import GardenStatusWrapper from './GardenStatusWrapper.svelte';
  import { flagIcon, emailIcon, pencilIcon } from '$lib/images/icons';
  import routes from '$lib/routes';
  import { SUPPORT_EMAIL } from '$lib/constants';
  import ReloadSuggestion from '$lib/components/ReloadSuggestion.svelte';
  import EmailChangeModal from './EmailChangeModal.svelte';
  import { countryNames } from '$lib/stores/countryNames';
  import NotificationSection from './NotificationSection.svelte';
  import NewChatEmailRequiredModal from './NewChatEmailRequiredModal.svelte';
  import { hasAnyActivePushRegistration } from '$lib/util/push-registrations';
  import { loadedPushRegistrations } from '$lib/stores/pushRegistrations';
  import { hasAutoRenewingSubscription, hasValidSubscription } from '$lib/stores/subscription';
  import { onMount } from 'svelte';
  import { createCustomerPortalSession } from '$lib/api/functions';
  import { coercedLocale } from '$lib/stores/app';
  import * as Sentry from '@sentry/sveltekit';
  import isFirebaseError from '$lib/util/types/isFirebaseError';
  import { lr } from '$lib/util/translation-helpers';
  import { isRenewalPeriod } from '$lib/util/is-renewal-period';
  import logger from '$lib/util/logger';

  let showAccountDeletionModal = $state(false);
  let showEmailChangeModal = $state(false);
  let showNewChatEmailRequiredModal = $state(false);

  if (!$user) {
    goto($lr(`${routes.SIGN_IN}?continueUrl=${encodeURIComponent($lr(routes.ACCOUNT))}`));
  }

  const onMailPreferenceChanged = async (event: Event) => {
    const target = event.target as HTMLInputElement;
    const { name, checked } = target;

    // New chat message emails may only be turned off by people who stay reachable through
    // mobile push notifications. Firestore rules can't express this, since it depends on
    // the push-registrations subcollection, hence this frontend-only gate.
    if (
      name === 'newChat' &&
      !checked &&
      !($loadedPushRegistrations && $hasAnyActivePushRegistration)
    ) {
      // The stored preference didn't change, so Svelte won't reset the input for us.
      target.checked = true;
      showNewChatEmailRequiredModal = true;
      return;
    }

    try {
      await updateMailPreferences(name as 'newChat' | 'news', checked);
      notify.success($_('account.notify.preferences-update'), 3500);
    } catch (ex) {
      logger.log(ex);
      Sentry.captureException(ex, { extra: { context: 'Error while updating mail prefs' } });
    }
  };

  let isResendingEmail = $state(false);
  let hasResentEmail = $state(false);
  const doResendEmail = async () => {
    try {
      isResendingEmail = true;
      await resendAccountVerification();
      hasResentEmail = true;
      isResendingEmail = false;
    } catch (ex) {
      logger.error(ex);
      if (isFirebaseError(ex)) {
        notify.danger(
          $_('account.notify.resend-error', { values: { support: SUPPORT_EMAIL } }),
          12000
        );
      } else {
        notify.danger(`${ex}`, 15000);
      }
      Sentry.captureException(ex, {
        extra: { context: 'Resending account verification email' }
      });
      isResendingEmail = false;
      hasResentEmail = false;
    }
  };

  // Proactively request a customer portal link if it may be used.
  // This leads to it being immediately ready to be inserted as a simple anchor link, and prevents potential popup blockers
  // with a JS-triggered redirect.
  let customerPortalLink: string | undefined = $state();
  // TEST DO REPLACE AGAIN
  // let customerPortalLink = 'https://stripe.com';
  onMount(async () => {
    if ($hasAutoRenewingSubscription) {
      const { data } = await createCustomerPortalSession();
      customerPortalLink = data.url;
    }
  });

  const formatDate = (locale: string, date: Date) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { dateStyle: 'short' }).format(
      date
    );

  /**
   * Only call with a loaded member
   */
  function invalidMembershipAction() {
    if (
      $user!.stripeSubscription?.collectionMethod === 'charge_automatically' &&
      $user!.stripeSubscription.latestInvoiceStatus === 'open'
    ) {
      // For charge_automatically subs that are still in their renewal window, open the portal
      // because this includes ways to update your payment method for the subscription (and it's
      // not just a one-off invoice)
      if (customerPortalLink) {
        window.open(customerPortalLink, '_blank');
      } else {
        // portal not loaded yet, do nothing...
      }
    } else {
      // Really expired
      window.location.href = `${$lr(routes.ABOUT_MEMBERSHIP)}#pricing`;
    }
  }
</script>

<svelte:head>
  <title>{$_('account.title')} | {$_('generics.wtmg.explicit')}</title>
  <script
    src="https://tally.so/widgets/embed.js"
    onload={() => {
      document.dispatchEvent(new CustomEvent('tally-loaded'));
    }}
  ></script>
</svelte:head>

{#if $user}
  <div class="wrapper">
    <div class="avatar">
      <Avatar large name={$user.firstName} border={!!$user.superfan} />
    </div>
    <div class="content">
      <section class="user-information">
        <h2 class="notranslate">{$user.firstName} {$user.lastName}</h2>
        <div
          class="infogrid"
          class:has-sub-info={!!$user.stripeSubscription &&
            !(
              !isRenewalPeriod($user.stripeSubscription) &&
              $user.stripeSubscription.status === 'canceled'
            )}
          class:auto-renewing={$hasAutoRenewingSubscription}
          class:valid={$hasValidSubscription}
        >
          <div class="email-address">
            <span class="icon icon--left">
              <Icon icon={emailIcon} />
            </span>
            <span class="notranslate">{$user.email}</span>
            <button class="icon icon--right" onclick={() => (showEmailChangeModal = true)}>
              <Icon icon={pencilIcon} clickable />
              <!-- Text for accessibility -->
              <span class="screen-reader">{$_('account.change-email.modal.title')}</span>
            </button>
          </div>
          <div class="flag-container">
            <span class="icon flag">
              <Icon icon={flagIcon} />
            </span>
            {$countryNames[$user.countryCode]}
          </div>
          {#if $hasValidSubscription && $user.stripeSubscription}
            <p class="superfan-validity">
              {#if $hasAutoRenewingSubscription && typeof $user.stripeSubscription?.canceledAt === 'number'}
                <!-- The user scheduled the cancellation -->
                ✅ {@html $_('account.superfan.auto-canceled', {
                  values: {
                    date: formatDate(
                      $coercedLocale,
                      new Date($user.stripeSubscription?.cancelAt * 1000)
                    )
                  }
                })}
              {:else if $hasAutoRenewingSubscription}
                ✅ {@html $_('account.superfan.auto-active', {
                  values: {
                    date: formatDate(
                      $coercedLocale,
                      new Date($user.stripeSubscription.currentPeriodEnd * 1000)
                    )
                  }
                })}
              {/if}
            </p>
            {#if $hasAutoRenewingSubscription}
              <Button
                small
                inverse
                link
                orange={false}
                target="_blank"
                href={customerPortalLink ?? ''}
              >
                {$_('account.superfan.btn-manage')}
              </Button>
            {/if}
          {:else if $user.stripeSubscription && isRenewalPeriod($user.stripeSubscription)}
            <!-- The invalid/expired subscription state is assumed from the alternative of the case above -->
            <!-- Extra qualification: this is not the initial invoice, to exclude manual superfans etc -->
            <p class="superfan-validity invalid">
              {#if $user.stripeSubscription.collectionMethod === 'charge_automatically'}
                {#if $user.stripeSubscription.latestInvoiceStatus === 'open'}
                  <!-- If the invoice is still open, we're still in the renewal window
                        of the current sub
                  -->
                  {@html $_('account.superfan.charge-automatically.payment-failed')}
                {:else}
                  {@html $_('account.superfan.charge-automatically.expired')}
                {/if}
              {:else}
                {@html $_('account.superfan.send-invoice-just-ended')}
              {/if}
            </p>
            <Button xxsmall uppercase onclick={invalidMembershipAction}>
              {#if $user.stripeSubscription.collectionMethod === 'charge_automatically' && $user.stripeSubscription.latestInvoiceStatus === 'open'}
                {$_('account.superfan.charge-automatically.update-payment-method')}
              {:else}
                <!-- Normally should not appear anymore, we don't have send_invoice subscriptions anymore -->
                {$_('account.superfan.renew-btn-text')}
              {/if}
            </Button>
          {/if}
        </div>
      </section>
      {#if !$user.emailVerified}
        <section>
          <h2>{$_('account.verify.title')}</h2>
          <div>
            <p>{$_('account.verify.text')}</p>
            {#if !hasResentEmail}
              <div class="resend-verification">
                <Button uppercase xsmall disabled={isResendingEmail} onclick={doResendEmail}>
                  {$_('account.verify.button')}
                </Button>
              </div>
            {:else}
              <p class="resend-verification">{$_('account.verify.sent')}</p>
            {/if}
            <ReloadSuggestion />
          </div>
        </section>
      {/if}
      <section>
        <h2>{$_('account.garden.title')}</h2>
        {#if !$user.garden}
          <p class="description">{$_('account.garden.unlisted.text')}</p>
          {#if !$user.emailVerified}
            <Button
              uppercase
              medium
              onclick={() => {
                notify.info($_('auth.verification.unverified'), 4000);
              }}
            >
              {$_('account.garden.unlisted.button')}
            </Button>
          {:else}
            <Button uppercase medium href={$lr(routes.ADD_GARDEN)}>
              {$_('account.garden.unlisted.button')}
            </Button>
          {/if}
        {:else if $user.emailVerified && $user.garden}
          <GardenStatusWrapper />
          <div class="mt-l">
            <Button href={$lr(routes.EDIT_GARDEN)} medium uppercase>
              {$_('garden.manage.action')}
            </Button>
          </div>
        {:else if $user.garden && !$user.emailVerified}
          <!-- This situation should never be possible today -->
          <p class="mb-m">{$_('account.garden.unverified.text')}</p>
        {/if}
      </section>
      <section>
        <h2>{$_('account.preferences.title')}</h2>
        <p>{$_('account.preferences.text')}</p>
        <ul class="preference-list">
          <li>
            <input
              disabled={$updatingMailPreferences}
              type="checkbox"
              id="new-chat"
              name="newChat"
              checked={$user.emailPreferences.newChat}
              onchange={onMailPreferenceChanged}
            />
            <label for="new-chat">{$_('account.preferences.chat')}</label>
          </li>
          <li>
            <input
              disabled={$updatingMailPreferences}
              type="checkbox"
              id="news"
              name="news"
              checked={$user.emailPreferences.news}
              onchange={onMailPreferenceChanged}
            />
            <label for="news">{@html $_('account.preferences.news')}</label>
          </li>
        </ul>
      </section>
      <NotificationSection />
      <section class="delete-account">
        <h2>{$_('account.delete.button-action')}</h2>
        <p class="description">{$_('account.delete.intro')}</p>
        <Button xxsmall onclick={() => (showAccountDeletionModal = true)}>
          {$_('account.delete.button-action')}
        </Button>
      </section>
    </div>
  </div>
{/if}

<AccountDeletionModal bind:show={showAccountDeletionModal} />
<NewChatEmailRequiredModal bind:show={showNewChatEmailRequiredModal} />
<EmailChangeModal bind:show={showEmailChangeModal} />

<style>
  button {
    /* Reset button styles */
    all: initial;
  }
  .wrapper {
    background-color: var(--color-white);
    box-shadow: 0px 0px 3.3rem rgba(0, 0, 0, 0.1);
    padding-top: 8rem;
    padding-bottom: 4rem;
    width: 100%;
    min-height: calc(calc(var(--vh, 1vh) * 100) - var(--height-footer) - var(--height-nav) - 14rem);
    margin-top: 10rem;
    position: relative;
    margin-bottom: 4rem;
  }

  .avatar {
    position: absolute;
    left: calc(50% - 5rem);
    top: -5rem;
  }

  .content {
    max-width: 60rem;
    width: 100%;
    margin: 0 auto;
    padding: 0 3rem;
  }

  section {
    margin-bottom: 4rem;
  }

  .user-information {
    padding-bottom: 2rem;
    border-bottom: 2px solid var(--color-gray);
    margin-bottom: 2rem;
  }

  .user-information > h2 {
    text-align: center;
  }

  .infogrid {
    display: grid;
    grid-template-columns: auto min-content;
    /* Aligns with email pref checkbox */
    gap: 1.2rem 1.5rem;
    padding: 0 1rem 0 4rem;
  }

  /* If the second row only has one element, or no elements  */
  .infogrid.valid:not(.auto-renewing),
  .infogrid:not(.has-sub-info) {
    display: flex;
    padding: 0;
    justify-content: center;
    flex-wrap: wrap;
  }
  .infogrid.valid:not(.auto-renewing) .superfan-validity {
    width: 100%;
    text-align: center;
  }
  .infogrid.valid:not(.auto-renewing) .email-address,
  .infogrid:not(.has-sub-info) .email-address {
    margin-right: 2rem;
  }

  .flag-container {
    /* Ensure that the flag icon never collapses
    despite a min-content in the parent grid
     */
    width: max-content;
  }
  .icon {
    width: 2rem;
    height: 1.5rem;
    display: inline-block;
  }
  .icon.flag {
    vertical-align: top;
  }

  .icon--left {
    margin-right: 0.8rem;
  }

  .icon--right {
    margin-left: 0.8rem;
  }

  .preference-list {
    padding-left: 4rem;
    margin: 1rem 0;
  }

  .preference-list li {
    display: flex;
    align-items: flex-start;
    margin-bottom: 0.4rem;
  }

  .preference-list label {
    margin-left: 1rem;
  }

  h2 {
    margin-bottom: 2rem;
    font-weight: 500;
    font-size: 1.8rem;
    line-height: 1.3;
  }
  .description {
    margin-bottom: 1rem;
  }

  .delete-account {
    border-top: 1px solid var(--color-gray);
    padding-top: 4rem;
  }

  /* Outlined orange button that fills on hover.
     The doubled class raises specificity above Button's own scoped styles. */
  .delete-account :global(.button.button) {
    background-color: var(--color-white);
    color: var(--color-orange);
    border: 1px solid var(--color-orange);
    border-radius: 0.6rem;
    padding: 0.9rem 2.4rem;
    transition:
      background-color 200ms ease-in-out,
      color 200ms ease-in-out;
  }
  .delete-account :global(.button.button .btn-text) {
    font-size: 1.6rem;
    font-weight: 500;
  }
  .delete-account :global(.button.button:hover),
  .delete-account :global(.button.button:focus-visible) {
    background-color: var(--color-orange);
    border-color: var(--color-orange);
    color: var(--color-white);
  }

  .resend-verification {
    margin-top: 1rem;
    display: block;
  }

  .infogrid :global(.button) {
    align-self: center;
    max-width: 12rem;
  }
  .infogrid.auto-renewing :global(.button) {
    text-align: left;
  }

  .content :global(section h2 div.badge) {
    font-size: 0.9em;
  }

  @media (max-width: 700px) {
    .wrapper {
      min-height: calc(calc(var(--vh, 1vh) * 100) - var(--height-nav) - 12rem);
      margin-bottom: 0;
    }
    .preference-list {
      padding-left: 2rem;
    }

    /* New badge: make smaller on mobile to prevent
       collapsing lines */
    .content :global(section h2 div.badge) {
      font-size: var(--paragraph-font-size);
      margin-right: 0;
    }
  }

  @media (max-width: 550px) {
    .infogrid {
      display: flex;
      padding: 0;
      justify-content: center;
      flex-wrap: wrap;
      text-align: center;
      gap: 0 1rem;
    }
    .infogrid :global(.button) {
      max-width: unset;
    }
    .superfan-validity {
      margin-top: 1.4rem;
      margin-bottom: 1rem;
    }
  }

  @media (max-width: 400px) {
    .email-address {
      margin-bottom: 1rem;
    }
  }
</style>
