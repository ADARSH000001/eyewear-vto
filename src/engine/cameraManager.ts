import type { CameraErrorState } from '../types/tracking';

const CAMERA_STARTUP_TIMEOUT_MS = 10_000;

const CAMERA_CONSTRAINTS: readonly MediaStreamConstraints[] = [
  {
    video: {
      facingMode: 'user',
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    },
    audio: false,
  },
  {
    video: {
      facingMode: 'user',
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
    audio: false,
  },
  {
    video: true,
    audio: false,
  },
];

export type CameraStartResult =
  | { status: 'active'; stream: MediaStream }
  | { status: 'autoplay_blocked'; stream: MediaStream; error: CameraErrorState }
  | { status: 'error'; error: CameraErrorState };

function getErrorName(error: unknown): string {
  if (error instanceof DOMException || error instanceof Error) {
    return error.name;
  }
  return '';
}

function isPermissionError(error: unknown): boolean {
  const name = getErrorName(error);
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  );
}

function isTimeoutError(error: unknown): boolean {
  return getErrorName(error) === 'TimeoutError';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) {
    return Promise.reject(new DOMException('Camera startup timed out', 'TimeoutError'));
  }

  return new Promise<T>((resolve, reject) => {
    const timerId = window.setTimeout(() => {
      reject(new DOMException('Camera startup timed out', 'TimeoutError'));
    }, timeoutMs);

    promise.then(
      (value) => {
        window.clearTimeout(timerId);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timerId);
        reject(err);
      },
    );
  });
}

function waitForVideoMetadata(
  videoElement: HTMLVideoElement,
  timeoutMs: number,
): Promise<void> {
  if (videoElement.readyState >= HTMLMediaElement.HAVE_METADATA) {
    return Promise.resolve();
  }

  return withTimeout(
    new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Failed to load video stream metadata'));
      };
      const cleanup = () => {
        videoElement.removeEventListener('loadedmetadata', onLoaded);
        videoElement.removeEventListener('error', onError);
      };

      videoElement.addEventListener('loadedmetadata', onLoaded, { once: true });
      videoElement.addEventListener('error', onError, { once: true });
    }),
    timeoutMs,
  );
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export class CameraManager {
  private stream: MediaStream | null = null;
  private sessionToken = 0;

  async startCamera(videoElement: HTMLVideoElement): Promise<CameraStartResult> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return {
        status: 'error',
        error: {
          code: 'unsupported',
          message: 'Camera access is not supported in this browser.',
        },
      };
    }

    const token = ++this.sessionToken;
    const deadlineAt = Date.now() + CAMERA_STARTUP_TIMEOUT_MS;

    // If stream is already open (e.g. after autoplay_blocked), reuse it inside the tap gesture.
    const hasLiveStream =
      this.stream !== null &&
      this.stream.getVideoTracks().some((track) => track.readyState === 'live');

    if (hasLiveStream && this.stream) {
      return this.attachAndPlay(videoElement, this.stream, deadlineAt, token);
    }

    stopMediaStream(this.stream);
    this.stream = null;

    let acquiredStream: MediaStream | null = null;
    let lastError: unknown = null;

    for (const constraints of CAMERA_CONSTRAINTS) {
      if (token !== this.sessionToken) {
        return {
          status: 'error',
          error: { code: 'unknown', message: 'Camera startup was cancelled.' },
        };
      }

      const remainingMs = deadlineAt - Date.now();
      try {
        const candidate = await withTimeout(
          navigator.mediaDevices.getUserMedia(constraints),
          remainingMs,
        );

        if (token !== this.sessionToken) {
          stopMediaStream(candidate);
          return {
            status: 'error',
            error: { code: 'unknown', message: 'Camera startup was cancelled.' },
          };
        }

        acquiredStream = candidate;
        break;
      } catch (error) {
        lastError = error;
        if (isTimeoutError(error) || isPermissionError(error)) {
          break;
        }
      }
    }

    if (!acquiredStream) {
      return {
        status: 'error',
        error: CameraManager.mapError(lastError),
      };
    }

    this.stream = acquiredStream;
    return this.attachAndPlay(videoElement, acquiredStream, deadlineAt, token);
  }

  private async attachAndPlay(
    videoElement: HTMLVideoElement,
    stream: MediaStream,
    deadlineAt: number,
    token: number,
  ): Promise<CameraStartResult> {
    videoElement.playsInline = true;
    videoElement.setAttribute('playsinline', 'true');
    videoElement.setAttribute('webkit-playsinline', 'true');
    videoElement.muted = true;
    videoElement.autoplay = true;
    if (videoElement.srcObject !== stream) {
      videoElement.srcObject = stream;
    }

    try {
      await waitForVideoMetadata(videoElement, deadlineAt - Date.now());
      if (token !== this.sessionToken) {
        stopMediaStream(stream);
        if (this.stream === stream) this.stream = null;
        return {
          status: 'error',
          error: { code: 'unknown', message: 'Camera startup was cancelled.' },
        };
      }

      await withTimeout(videoElement.play(), Math.max(2000, deadlineAt - Date.now()));

      if (token !== this.sessionToken) {
        stopMediaStream(stream);
        if (this.stream === stream) this.stream = null;
        return {
          status: 'error',
          error: { code: 'unknown', message: 'Camera startup was cancelled.' },
        };
      }

      return { status: 'active', stream };
    } catch (error) {
      if (getErrorName(error) === 'NotAllowedError') {
        return {
          status: 'autoplay_blocked',
          stream,
          error: {
            code: 'autoplay_blocked',
            message: 'Tap below to start your front camera preview.',
          },
        };
      }

      this.stopCamera(videoElement);
      return {
        status: 'error',
        error: CameraManager.mapError(error),
      };
    }
  }

  stopCamera(videoElement?: HTMLVideoElement | null): void {
    this.sessionToken++;
    stopMediaStream(this.stream);
    this.stream = null;
    if (videoElement && videoElement.srcObject !== null) {
      videoElement.srcObject = null;
    }
  }

  isActive(): boolean {
    return (
      this.stream !== null &&
      this.stream.getVideoTracks().some((track) => track.readyState === 'live')
    );
  }

  static mapError(error: unknown): CameraErrorState {
    const name = getErrorName(error);

    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return {
        code: 'permission_denied',
        message: 'Camera permission was denied. Allow camera access in your browser settings or upload a photo.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        code: 'not_found',
        message: 'No camera device was found. Connect a camera or try with an uploaded photo.',
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        code: 'in_use',
        message: 'Your camera is currently being used by another application.',
      };
    }
    if (name === 'TimeoutError') {
      return {
        code: 'timeout',
        message: 'Camera startup timed out after 10 seconds. Please retry or upload a photo.',
      };
    }

    return {
      code: 'unknown',
      message: 'Unable to start the camera. Please retry or try with a photo.',
    };
  }
}
