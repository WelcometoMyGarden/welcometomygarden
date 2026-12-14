const crypto = require('node:crypto');

/**
 * Header names of SendGrid's signed webhooks. Inbound Parse webhooks with a signing
 * security policy use the same headers as the Event Webhook.
 * https://www.twilio.com/docs/sendgrid/for-developers/parsing-email/securing-your-parse-webhooks
 */
exports.SIGNATURE_HEADER = 'X-Twilio-Email-Event-Webhook-Signature';
exports.TIMESTAMP_HEADER = 'X-Twilio-Email-Event-Webhook-Timestamp';

/**
 * Parses a SendGrid webhook verification key. SendGrid hands it out as a base64-encoded
 * DER SubjectPublicKeyInfo (P-256) without PEM armor; a PEM string is accepted too.
 * @param {string} publicKey
 * @returns {crypto.KeyObject}
 */
const toKeyObject = (publicKey) => {
  const trimmed = publicKey.trim();
  if (trimmed.startsWith('-----BEGIN')) {
    return crypto.createPublicKey(trimmed);
  }
  return crypto.createPublicKey({
    key: Buffer.from(trimmed, 'base64'),
    format: 'der',
    type: 'spki'
  });
};

/**
 * Verifies the ECDSA (P-256, SHA-256) signature of a signed SendGrid webhook request.
 *
 * The signed message is the timestamp header value followed by the raw request body.
 * The body is used as raw bytes: decoding it to a string first (like the
 * `@sendgrid/eventwebhook` helper does) corrupts binary attachment parts of
 * Inbound Parse requests and makes their verification fail.
 *
 * https://www.twilio.com/docs/sendgrid/for-developers/tracking-events/getting-started-event-webhook-security-features
 *
 * @param {object} params
 * @param {string} params.publicKey the verification key of the webhook's security policy
 * @param {Buffer} params.payload the raw request body
 * @param {string | undefined} params.signature value of {@link exports.SIGNATURE_HEADER}: a base64-encoded DER ECDSA signature
 * @param {string | undefined} params.timestamp value of {@link exports.TIMESTAMP_HEADER}
 * @returns {boolean} whether the signature is valid; never throws on malformed input
 */
exports.verifyWebhookSignature = ({ publicKey, payload, signature, timestamp }) => {
  if (!publicKey || !payload || !signature || !timestamp) {
    return false;
  }
  try {
    return crypto.verify(
      'sha256',
      Buffer.concat([Buffer.from(timestamp, 'utf8'), payload]),
      toKeyObject(publicKey),
      Buffer.from(signature, 'base64')
    );
  } catch {
    // Malformed key or signature
    return false;
  }
};
