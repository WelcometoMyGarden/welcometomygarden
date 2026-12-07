<script lang="ts">
  import { GIFT_CARD_URL } from '$lib/constants';
  import { anchorText } from '$lib/util/translation-helpers';
  import { _ } from 'svelte-i18n';
</script>

{@html $_('navigation.banner.gift-card', {
  values: {
    link: anchorText({
      href: GIFT_CARD_URL,
      linkText: $_('navigation.banner.gift-card-link-text'),
      style: 'text-decoration: underline; cursor: pointer;',
      newtab: true
    })
  }
})}
