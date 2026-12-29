// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

const captureException = vi.fn();
vi.mock('@sentry/browser', () => ({captureException: (...args: unknown[]) => captureException(...args)}));

const { geolocationErrorIsReportable, geolocationMessage, reportGeolocationError } = await import('./geolocation-message.ts');

describe('geolocationMessage', () => {
  it('names the browser when permission was denied, because that is what the user can change', () => {
    expect(geolocationMessage({code: 1}, 'show your location'))
      .toBe("Couldn't show your location — your browser is blocking location access for this site.");
  });

  it('distinguishes no fix from a refusal', () => {
    expect(geolocationMessage({code: 2}, 'place your marker'))
      .toBe("Couldn't place your marker — your device couldn't work out where you are.");
  });

  it('invites a retry on timeout, the one failure that often clears itself', () => {
    expect(geolocationMessage({code: 3}, 'show your location'))
      .toBe("Couldn't show your location — finding you took too long. Please try again.");
  });

  it('falls back rather than dropping the message for an unknown code', () => {
    expect(geolocationMessage({code: 99}, 'show your location'))
      .toBe("Couldn't show your location — your location is unavailable.");
  });
});

describe('geolocationErrorIsReportable', () => {
  it('does not count a refusal: the browser asked, the visitor said no, the feature worked', () => {
    expect(geolocationErrorIsReportable({code: 1})).toBe(false);
  });

  it('counts a device with no fix and a timeout, which can point at something real', () => {
    expect(geolocationErrorIsReportable({code: 2})).toBe(true);
    expect(geolocationErrorIsReportable({code: 3})).toBe(true);
  });

  it('counts a code it does not recognise rather than guessing it is benign', () => {
    expect(geolocationErrorIsReportable({code: 99})).toBe(true);
  });
});

describe('reportGeolocationError', () => {
  beforeEach(() => captureException.mockClear());
  const error = (code: number) => ({code, message: 'The operation couldn’t be completed. (kCLErrorDomain error 0.)'}) as GeolocationPositionError;

  it('files every report of one code in one issue, with the browser\'s own message and the wait', () => {
    const toasts: string[] = [];
    const el = document.createElement('div');
    el.addEventListener('report-error', e => toasts.push((e as CustomEvent).detail.message));
    reportGeolocationError(el, error(2), {action: 'show your location', control: 'map', waitedMs: 21_340});
    expect(toasts).toEqual(["Couldn't show your location — your device couldn't work out where you are."]);
    expect(captureException).toHaveBeenCalledOnce();
    expect(captureException.mock.calls[0]![1]).toEqual({
      fingerprint: ['geolocation', '2'],
      tags: {'geolocation.control': 'map', 'geolocation.code': '2'},
      extra: {browserMessage: 'The operation couldn’t be completed. (kCLErrorDomain error 0.)', waitedSeconds: 21.3},
    });
  });

  it('leaves out the wait when the control did not measure one', () => {
    reportGeolocationError(document.createElement('div'), error(3), {action: 'place your marker', control: 'report-form'});
    expect(captureException.mock.calls[0]![1].extra).not.toHaveProperty('waitedSeconds');
  });

  it('tells the visitor but not Sentry about a refusal', () => {
    reportGeolocationError(document.createElement('div'), error(1), {action: 'show your location', control: 'map'});
    expect(captureException).not.toHaveBeenCalled();
  });
});
