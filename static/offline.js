(function () {
  var taal;
  try {
    taal = localStorage.getItem('lezer.taal');
  } catch {
    // No saved preference.
  }
  if (taal !== 'nl' && taal !== 'en') {
    taal = document.cookie
      .split('; ')
      .find((value) => value.startsWith('lezer_taal='))
      ?.split('=')[1];
  }
  if (taal !== 'en') return;
  document.documentElement.lang = 'en';
  document.getElementById('offline-title').textContent = 'No connection';
  document.getElementById('offline-text').textContent =
    'This page is not stored on this device yet. You can read and highlight books you opened here while connected.';
  document.getElementById('offline-link').textContent = 'Go to the library';
})();
