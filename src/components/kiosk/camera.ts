const CAMERA_KEY = "kiosk-camera";
const CAMERA_CONSTRAINTS = { width: { ideal: 1280 }, height: { ideal: 960 } };

/**
 * Opens the camera. Kiosk PCs can have virtual cameras that never send a picture, so
 * when the default one fails each camera is tried in turn, and the one that works is
 * remembered for next time.
 */
export async function openCamera(): Promise<MediaStream> {
  const open = (deviceId?: string) =>
    navigator.mediaDevices.getUserMedia({
      audio: false,
      video: deviceId ? { ...CAMERA_CONSTRAINTS, deviceId: { exact: deviceId } } : CAMERA_CONSTRAINTS,
    });
  // A named camera must never silently switch to a different video source.
  const mode = new URLSearchParams(window.location.search).get("camera");
  if (mode === "obs" || mode === "logitech") {
    const name = mode === "obs" ? "OBS Virtual Camera" : "Logitech QuickCam Communicate STX";
    const findCamera = async () => (await navigator.mediaDevices.enumerateDevices())
      .find(device => device.kind === "videoinput" && device.label.startsWith(name));
    let source = await findCamera();
    if (!source && !(await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === "videoinput" && d.label)) {
      // Browsers hide camera names until video permission is granted.
      const permission = await open();
      try {
        source = await findCamera();
      } finally {
        permission.getTracks().forEach(track => track.stop());
      }
    }
    if (!source?.deviceId) throw new Error(name + " unavailable");
    return open(source.deviceId);
  }
  const remember = (stream: MediaStream) => {
    const id = stream.getVideoTracks()[0]?.getSettings().deviceId;
    try {
      if (id) localStorage.setItem(CAMERA_KEY, id);
    } catch {
      // Storage may be unavailable; the camera still works.
    }
    return stream;
  };

  let saved: string | null = null;
  try {
    saved = localStorage.getItem(CAMERA_KEY);
  } catch {
    saved = null;
  }
  if (saved) {
    try {
      return remember(await open(saved));
    } catch {
      // The remembered camera is gone; fall through to the others.
    }
  }
  try {
    return remember(await open());
  } catch (first) {
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
    for (const camera of cameras) {
      if (camera.deviceId === saved) continue;
      try {
        return remember(await open(camera.deviceId));
      } catch {
        // Try the next one.
      }
    }
    throw first;
  }
}

