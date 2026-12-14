const assert = require('node:assert');
const crypto = require('node:crypto');
const proxyquire = require('proxyquire');
const sinon = require('sinon');
// Initializes the Firebase app that parseInboundEmail's dependencies need
require('../seeders/app');
const {
  verifyWebhookSignature,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER
} = require('../src/sendgrid/verifyWebhookSignature');

// Test vector of SendGrid's own helper, see
// https://github.com/sendgrid/sendgrid-nodejs/blob/main/packages/eventwebhook/src/eventwebhook.spec.js
const SENDGRID_VECTOR = {
  publicKey:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE83T4O/n84iotIvIW4mdBgQ/7dAfSmpqIM8kF9mN1flpVKS3GRqe62gw+2fNNRaINXvVpiglSI8eNEc6wEA3F+g==',
  signature:
    'MEUCIGHQVtGj+Y3LkG9fLcxf3qfI10QysgDWmMOVmxG0u6ZUAiEAyBiXDWzM+uOe5W0JuG+luQAbPIqHh89M15TluLtEZtM=',
  timestamp: '1600112502',
  payload: Buffer.from(
    JSON.stringify([
      {
        email: 'hello@world.com',
        event: 'dropped',
        reason: 'Bounced Address',
        sg_event_id: 'ZHJvcC0xMDk5NDkxOS1MUnpYbF9OSFN0T0doUTRrb2ZTbV9BLTA',
        sg_message_id: 'LRzXl_NHStOGhQ4kofSm_A.filterdrecv-p3mdw1-756b745b58-kmzbl-18-5F5FC76C-9.0',
        'smtp-id': '<LRzXl_NHStOGhQ4kofSm_A@ismtpd0039p1iad1.sendgrid.net>',
        timestamp: 1600112492
      }
    ]) + '\r\n'
  )
};

const generateKeys = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    privateKey,
    // The format SendGrid returns the key of a security policy in
    publicKeyBase64: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    publicKeyPem: /** @type {string} */ (publicKey.export({ format: 'pem', type: 'spki' }))
  };
};

/**
 * @param {crypto.KeyObject} privateKey
 * @param {string} timestamp
 * @param {Buffer} payload
 */
const sign = (privateKey, timestamp, payload) =>
  crypto
    .sign('sha256', Buffer.concat([Buffer.from(timestamp, 'utf8'), payload]), privateKey)
    .toString('base64');

describe('SendGrid webhook signature verification', () => {
  const { privateKey, publicKeyBase64, publicKeyPem } = generateKeys();
  const timestamp = '1765700000';
  const payload = Buffer.from(
    '--boundary\r\nContent-Disposition: form-data; name="text"\r\n\r\nHi'
  );
  const signature = sign(privateKey, timestamp, payload);

  it("verifies SendGrid's own test vector", () => {
    assert.strictEqual(verifyWebhookSignature(SENDGRID_VECTOR), true);
  });

  it('verifies a valid signature with a base64 DER key', () => {
    assert.strictEqual(
      verifyWebhookSignature({ publicKey: publicKeyBase64, payload, signature, timestamp }),
      true
    );
  });

  it('verifies a valid signature with a PEM key', () => {
    assert.strictEqual(
      verifyWebhookSignature({ publicKey: publicKeyPem, payload, signature, timestamp }),
      true
    );
  });

  it('verifies a payload with bytes that are not valid UTF-8, like binary attachments', () => {
    const binaryPayload = Buffer.concat([payload, Buffer.from([0xff, 0xfe, 0x00, 0xc3, 0x28])]);
    assert.strictEqual(
      verifyWebhookSignature({
        publicKey: publicKeyBase64,
        payload: binaryPayload,
        signature: sign(privateKey, timestamp, binaryPayload),
        timestamp
      }),
      true
    );
  });

  it('rejects a modified payload', () => {
    assert.strictEqual(
      verifyWebhookSignature({
        publicKey: publicKeyBase64,
        payload: Buffer.concat([payload, Buffer.from('!')]),
        signature,
        timestamp
      }),
      false
    );
  });

  it('rejects a modified timestamp', () => {
    assert.strictEqual(
      verifyWebhookSignature({
        publicKey: publicKeyBase64,
        payload,
        signature,
        timestamp: '1765700001'
      }),
      false
    );
  });

  it('rejects a signature made with another key', () => {
    const other = generateKeys();
    assert.strictEqual(
      verifyWebhookSignature({
        publicKey: publicKeyBase64,
        payload,
        signature: sign(other.privateKey, timestamp, payload),
        timestamp
      }),
      false
    );
  });

  it('returns false instead of throwing on missing or malformed input', () => {
    const valid = { publicKey: publicKeyBase64, payload, signature, timestamp };
    [
      { ...valid, signature: undefined },
      { ...valid, timestamp: undefined },
      { ...valid, publicKey: '' },
      { ...valid, payload: undefined },
      { ...valid, signature: 'not a signature' },
      { ...valid, publicKey: 'bm90IGEga2V5' }
    ].forEach((params) => {
      // @ts-ignore deliberately invalid input
      assert.strictEqual(verifyWebhookSignature(params), false);
    });
  });
});

describe('the inbound email webhook handler', () => {
  const { privateKey, publicKeyBase64 } = generateKeys();
  const chatId = 'ea2SDFfsea213eafsf';
  const boundary = 'wtmgTestBoundary';
  /** @type {Record<string, string>} */
  const fields = {
    text: `Thanks, see you then!

On Tue, 18 Jun 2024 at 18:56, Welcome To My Garden <support@welcometomygarden.org> wrote:
> Reply to Alex <https://welcometomygarden.org/chat/alex/${chatId}>`,
    from: 'Alex Test <testemail@gmail.com>',
    envelope: '{"to":["reply@parse.testparse"],"from":"testemail@gmail.com"}',
    dkim: '{@gmail.com : pass}',
    sender_ip: '209.85.208.46'
  };
  const rawBody = Buffer.from(
    Object.entries(fields)
      .map(
        ([name, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
      )
      .join('') + `--${boundary}--\r\n`
  );
  const timestamp = '1765700000';

  let sendMessageFromEmail;
  let sendEmailReplyError;
  let parseInboundEmail;
  /** @type {string | undefined} */
  let functionsEmulatorEnv;

  /**
   * @param {string} publicKey
   */
  const loadHandler = (publicKey) =>
    proxyquire('../src/sendgrid/parseInboundEmail', {
      '../sharedConfig': { getSendgridInboundParsePublicKey: () => publicKey },
      '../chat': { sendMessageFromEmail },
      '../mail': { sendEmailReplyError },
      '../util/plausible': { sendPlausibleEvent: sinon.fake.resolves(undefined) }
    }).parseInboundEmail;

  /**
   * @param {Record<string, string>} signatureHeaders
   */
  const createRequest = (signatureHeaders) => {
    /** @type {Record<string, string>} */
    const headers = {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      ...Object.fromEntries(
        Object.entries(signatureHeaders).map(([name, value]) => [name.toLowerCase(), value])
      )
    };
    return {
      method: 'POST',
      headers,
      rawBody,
      get: (/** @type {string} */ name) => headers[name.toLowerCase()]
    };
  };

  const createResponse = () => {
    const res = { status: sinon.stub(), send: sinon.fake() };
    res.status.returns(res);
    return res;
  };

  beforeEach(() => {
    sendMessageFromEmail = sinon.fake.resolves(undefined);
    sendEmailReplyError = sinon.fake.resolves(undefined);
    parseInboundEmail = loadHandler(publicKeyBase64);
    // Verification is skipped in the emulator when no key is set; make sure tests don't run as if in it
    functionsEmulatorEnv = process.env.FUNCTIONS_EMULATOR;
    delete process.env.FUNCTIONS_EMULATOR;
  });

  afterEach(() => {
    if (functionsEmulatorEnv !== undefined) {
      process.env.FUNCTIONS_EMULATOR = functionsEmulatorEnv;
    }
  });

  it('sends the reply as a chat message when the request is signed by SendGrid', async () => {
    const res = createResponse();
    await parseInboundEmail(
      createRequest({
        [SIGNATURE_HEADER]: sign(privateKey, timestamp, rawBody),
        [TIMESTAMP_HEADER]: timestamp
      }),
      res
    );

    sinon.assert.calledOnceWithMatch(sendMessageFromEmail, {
      chatId,
      fromEmail: 'testemail@gmail.com'
    });
    sinon.assert.notCalled(res.status);
    sinon.assert.calledOnceWithExactly(res.send, 'OK');
  });

  /**
   * @param {any} res
   */
  const assertRejected = (res) => {
    sinon.assert.calledOnceWithExactly(res.status, 403);
    sinon.assert.notCalled(sendMessageFromEmail);
    // A forged sender must not receive an error email
    sinon.assert.notCalled(sendEmailReplyError);
  };

  it('rejects an unsigned request', async () => {
    const res = createResponse();
    await parseInboundEmail(createRequest({}), res);
    assertRejected(res);
  });

  it('rejects a request with an invalid signature', async () => {
    const res = createResponse();
    await parseInboundEmail(
      createRequest({
        [SIGNATURE_HEADER]: sign(generateKeys().privateKey, timestamp, rawBody),
        [TIMESTAMP_HEADER]: timestamp
      }),
      res
    );
    assertRejected(res);
  });

  it('rejects every request when no public key is configured', async () => {
    parseInboundEmail = loadHandler('');
    const res = createResponse();
    await parseInboundEmail(
      createRequest({
        [SIGNATURE_HEADER]: sign(privateKey, timestamp, rawBody),
        [TIMESTAMP_HEADER]: timestamp
      }),
      res
    );
    assertRejected(res);
  });
});
