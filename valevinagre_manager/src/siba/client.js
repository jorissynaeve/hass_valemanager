'use strict';

// SOAP-aanroep naar SIBA: EntregaBoletinsAlojamento(UnidadeHoteleira, Estabelecimento, ChaveAcesso, Boletins[base64 XML]).
//
// BELANGRIJK (zie de SIBA-documentatie en een test op de testomgeving): SIBA antwoordt ook bij een fout met HTTP 200.
// Het resultaat is de tekst "0" als alles is aangenomen; anders staat er een XML in met de fouten:
//   <ErrosBA><RetornoBA><Linha>0</Linha><Codigo_Retorno>51</Codigo_Retorno><Descricao>…</Descricao></RetornoBA>…</ErrosBA>
// Wie alleen naar de HTTP-status kijkt (zoals de oude plugin) ziet een fout dus als 'gelukt'.

const config = require('./config');

const escapeXml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescapeXml = (v) => String(v || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => { const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? m[1].trim() : ''; };

function envelope(xml) {
  const b64 = Buffer.from(xml, 'utf8').toString('base64');
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="http://sef.pt/">
  <soapenv:Header/><soapenv:Body>
    <urn:EntregaBoletinsAlojamento>
      <urn:UnidadeHoteleira>${escapeXml(config.nipc())}</urn:UnidadeHoteleira>
      <urn:Estabelecimento>${escapeXml(config.estab())}</urn:Estabelecimento>
      <urn:ChaveAcesso>${escapeXml(config.key())}</urn:ChaveAcesso>
      <urn:Boletins>${b64}</urn:Boletins>
    </urn:EntregaBoletinsAlojamento>
  </soapenv:Body></soapenv:Envelope>`;
}

// Het antwoord van SIBA lezen -> { ok, errors: [{ line, code, description }], text }
function parseResult(soapText) {
  if (/faultstring/i.test(soapText)) return { ok: false, fault: tag(soapText, 'faultstring') || 'SOAP-fout', errors: [], text: soapText.slice(0, 500) };
  const result = unescapeXml(tag(soapText, 'EntregaBoletinsAlojamentoResult')).trim();
  if (result === '0') return { ok: true, errors: [], text: '0' };
  const errors = [...result.matchAll(/<RetornoBA>([\s\S]*?)<\/RetornoBA>/gi)].map((m) => ({
    line: tag(m[1], 'Linha'), code: tag(m[1], 'Codigo_Retorno'), description: tag(m[1], 'Descricao'),
  }));
  return { ok: false, errors, text: result.slice(0, 1000) };
}

// Fouten waarbij zeker niets bij SIBA is aangekomen (bv. geen verbinding). Bij andere netwerkfouten (time-out, afgebroken
// verbinding) weten we niet of SIBA het bestand wel kreeg: dan niet blind opnieuw versturen (dubbele boekingen).
const NOT_SENT = new Set(['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID']);

// xml -> { status: 'ok' | 'rejected' | 'failed' | 'uncertain', message, errors, raw }
async function send(xml, { timeoutMs = 60_000 } = {}) {
  if (!config.key()) return { status: 'failed', message: 'Geen toegangssleutel (chave de acesso) ingesteld', errors: [], raw: '' };
  let res;
  let text;
  try {
    res = await fetch(config.url(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '"http://sef.pt/EntregaBoletinsAlojamento"' },
      body: envelope(xml),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await res.text();
  } catch (err) {
    const code = err.cause?.code || err.code || '';
    if (NOT_SENT.has(code)) return { status: 'failed', message: `Geen verbinding met SIBA (${code})`, errors: [], raw: '' };
    return { status: 'uncertain', message: `Geen (volledig) antwoord van SIBA${code ? ` (${code})` : err.name === 'TimeoutError' ? ' (time-out)' : ''}: het is niet zeker of het bestand is aangekomen`, errors: [], raw: '' };
  }
  // 5xx = serverfout aan hun kant; ook dan kan het bestand verwerkt zijn, dus ook onzeker
  if (!res.ok && !/EntregaBoletinsAlojamentoResult/.test(text)) {
    return { status: res.status >= 500 ? 'uncertain' : 'failed', message: `HTTP-fout ${res.status} van SIBA`, errors: [], raw: text.slice(0, 500) };
  }
  const parsed = parseResult(text);
  if (parsed.ok) return { status: 'ok', message: 'Aangenomen door SIBA', errors: [], raw: '0' };
  if (parsed.fault) return { status: 'rejected', message: `SOAP-fout van SIBA: ${parsed.fault}`, errors: [], raw: parsed.text };
  const message = parsed.errors.length
    ? parsed.errors.map((e) => `${e.code}: ${e.description}${e.line && e.line !== '0' ? ` (regel ${e.line})` : ''}`).join('; ')
    : `Onbekend antwoord van SIBA: ${parsed.text.slice(0, 200)}`;
  return { status: 'rejected', message, errors: parsed.errors, raw: parsed.text };
}

module.exports = { send, parseResult, envelope };
