'use strict';

// Een probleem bij het omzetten naar SIBA. 'kind' bepaalt welke oplossing we kunnen aanbieden:
//   country  onbekend land/nationaliteit  (value = de tekst uit Smoobu)
//   doctype  onbekend documenttype        (value = de tekst uit Smoobu)
//   missing  verplichte velden ontbreken, of het check-in is niet (volledig) ingevuld
//   date     ongeldige of afwijkende datum
class Problem extends Error {
  constructor(message, kind = 'missing', value = '') {
    super(message);
    this.kind = kind;
    this.value = value;
  }

  // Zelfde probleem met een voorvoegsel (bv. "Gast 2: ...")
  prefixed(prefix) { return new Problem(`${prefix}: ${this.message}`, this.kind, this.value); }
}

module.exports = { Problem };
