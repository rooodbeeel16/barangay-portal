/* =====================================================
   id-camera.js — take a photo of an ID inside a card-shaped frame.
   IdCamera.open({ title, onPhoto(blob), onUpload() })
   ===================================================== */
var IdCamera = (function () {
  // Browsers only give camera access on HTTPS or localhost
  var supported = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.HTMLDialogElement);
  var dialog, video, stream, options, facing;
  var session = 0; // ignores a camera that starts after it is no longer wanted
  var retried = false;

  function el(name) { return dialog.querySelector('.idcam-' + name); }

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'idcam';
    dialog.setAttribute('aria-labelledby', 'idcamTitle');
    dialog.innerHTML =
      '<video playsinline muted></video>' +
      '<div class="idcam-frame"><span></span><span></span><span></span><span></span>' +
        '<p class="idcam-title" id="idcamTitle"></p></div>' +
      '<button type="button" class="idcam-back" aria-label="Close camera"><i class="fa-solid fa-chevron-left"></i></button>' +
      '<div class="idcam-bottom">' +
        '<div class="idcam-problem"><span>Have a problem?</span><button type="button" class="idcam-upload">Upload a photo</button></div>' +
        '<div class="idcam-controls">' +
          '<button type="button" class="idcam-icon idcam-help" aria-label="Photo tips"><i class="fa-regular fa-circle-question"></i></button>' +
          '<button type="button" class="idcam-shutter" aria-label="Take photo"></button>' +
          '<button type="button" class="idcam-icon idcam-flip" aria-label="Switch camera" hidden><i class="fa-solid fa-camera-rotate"></i></button>' +
        '</div>' +
      '</div>' +
      '<div class="idcam-panel" role="alert" hidden><p></p><ul>' +
        '<li>Fit all four corners inside the frame</li>' +
        '<li>Use good light and avoid glare</li>' +
        '<li>Hold still until the text is sharp</li>' +
      '</ul>' +
      '<button type="button" class="is-primary idcam-panel-upload">Upload a photo instead</button>' +
      '<button type="button" class="is-plain idcam-panel-close">Close</button></div>';
    document.body.appendChild(dialog);
    video = dialog.querySelector('video');

    el('back').addEventListener('click', function () { dialog.close(); });
    el('upload').addEventListener('click', upload);
    el('panel-upload').addEventListener('click', upload);
    el('help').addEventListener('click', function () { showPanel('Tips for a clear photo', true); });
    el('panel-close').addEventListener('click', function () {
      if (stream) el('panel').hidden = true; else dialog.close();
    });
    el('flip').addEventListener('click', function () {
      facing = facing === 'environment' ? 'user' : 'environment';
      start();
    });
    el('shutter').addEventListener('click', capture);
    video.addEventListener('playing', enableShutter);
    video.addEventListener('resize', enableShutter);
    dialog.addEventListener('close', stop);
  }

  // Just after starting, a camera can report a tiny placeholder frame
  function hasPicture() { return video.videoWidth > 16 && video.videoHeight > 16; }

  function enableShutter() {
    if (hasPicture()) el('shutter').disabled = false;
  }

  function showPanel(message, tips) {
    el('panel').querySelector('p').textContent = message;
    el('panel').querySelector('ul').hidden = !tips;
    el('panel').hidden = false;
  }

  function stop() {
    session++;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    video.srcObject = null;
  }

  async function start() {
    stop();
    var mine = session;
    el('shutter').disabled = true;
    try {
      var next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      if (mine !== session) { next.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = next;
      // Fires if the phone takes the camera away, not when we stop it ourselves
      stream.getVideoTracks()[0].addEventListener('ended', function () {
        if (mine === session) recover();
      });
      video.srcObject = stream;
      await video.play();
      var devices = await navigator.mediaDevices.enumerateDevices();
      el('flip').hidden = devices.filter(function (d) { return d.kind === 'videoinput'; }).length < 2;
    } catch (e) {
      if (mine !== session) return;
      if (e.name === 'NotAllowedError') {
        showPanel('The camera is blocked. Allow camera access in your browser, or upload a photo instead.', false);
      } else {
        recover();
      }
    }
  }

  // Try once more, then offer upload so nobody is left with a dead screen
  function recover() {
    stop();
    el('shutter').disabled = true;
    if (retried) {
      showPanel('The camera could not be started. You can upload a photo instead.', false);
      return;
    }
    retried = true;
    var mine = session;
    setTimeout(function () { if (mine === session) start(); }, 500);
  }

  // Keeps what is inside the frame, plus a small margin so corners aren't cut off
  function capture() {
    var view = video.getBoundingClientRect();
    var frame = el('frame').getBoundingClientRect();
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!hasPicture()) return;
    var scale = Math.max(view.width / vw, view.height / vh); // object-fit: cover
    var margin = frame.width * 0.04;
    var x = (frame.left - margin - view.left + (vw * scale - view.width) / 2) / scale;
    var y = (frame.top - margin - view.top + (vh * scale - view.height) / 2) / scale;
    var right = Math.min(vw, x + (frame.width + margin * 2) / scale);
    var bottom = Math.min(vh, y + (frame.height + margin * 2) / scale);
    x = Math.max(0, x);
    y = Math.max(0, y);

    var canvas = document.createElement('canvas');
    canvas.width = Math.round(right - x);
    canvas.height = Math.round(bottom - y);
    canvas.getContext('2d').drawImage(video, x, y, right - x, bottom - y, 0, 0, canvas.width, canvas.height);
    el('shutter').disabled = true;
    var done = options.onPhoto, mine = session;
    canvas.toBlob(function (blob) {
      if (!blob || mine !== session) return;
      dialog.close();
      done(blob);
    }, 'image/jpeg', 0.92);
  }

  function upload() {
    dialog.close();
    options.onUpload();
  }

  function open(opts) {
    if (!dialog) build();
    options = opts;
    facing = 'environment'; // the back camera
    retried = false;
    dialog.querySelector('#idcamTitle').textContent = opts.title;
    el('panel').hidden = true;
    el('flip').hidden = true;
    dialog.showModal();
    start();
  }

  return { supported: supported, open: open };
})();
