// Datumkiezer van het toegangsformulier: een klik ergens in het veld opent de kalender (waar de browser dat kan).
(function () {
  var input = document.getElementById('arrival');
  if (!input || typeof input.showPicker !== 'function') return;
  input.addEventListener('click', function () {
    try { input.showPicker(); } catch (e) { /* de browser weigert het: het veld blijft gewoon typbaar */ }
  });
})();
