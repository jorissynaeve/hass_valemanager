'use strict';

// Een probleem bij het omzetten naar SIBA. 'kind' bepaalt welke oplossing we kunnen aanbieden:
//   country  onbekend land/nationaliteit  (value = de tekst uit Smoobu)
//   doctype  onbekend documenttype        (value = de tekst uit Smoobu)
//   missing  verplichte velden ontbreken  (meta.fields = welke velden van welke gast)
//   date     ongeldige datum              (meta = { guest, key, label, suggestion })
// 'meta.guest' is de index van de gast (0 = hoofdgast); -1 betekent aankomst/vertrek van de hele boeking.
class Problem extends Error {
  constructor(message, kind = 'missing', value = '', meta = {}) {
    super(message);
    this.kind = kind;
    this.value = value;
    this.meta = meta;
  }

  // Zelfde probleem met een voorvoegsel (bv. "Gast 2: ...") en de index van de gast erbij
  prefixed(prefix, guest) {
    return new Problem(`${prefix}: ${this.message}`, this.kind, this.value, { ...this.meta, guest });
  }
}

module.exports = { Problem };
