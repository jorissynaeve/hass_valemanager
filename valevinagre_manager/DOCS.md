# Vale Vinagre Manager

Home Assistant-add-on met de layout van de channel-manager, een lijst van alle boekingen (verleden en toekomst)
en de SIBA-gegevens die gasten tijdens de online check-in invulden. **Alleen lezen**: er wordt niets in Smoobu gewijzigd
en niets naar SIBA verstuurd.

## Installeren (Home Assistant OS)
1. Zet de map `valevinagre_manager` in de map `addons` van Home Assistant (bv. via de *Samba share*-add-on: `\homeassistant\addons`).
2. *Instellingen → Add-ons → Add-on store → ⋮ → Controleren op updates*. Onder *Lokale add-ons* verschijnt **Vale Vinagre Manager**.
3. Installeren (de eerste build duurt enkele minuten: er zit een Chromium in), starten, en *Weergeven in zijbalk* aanzetten.

## Instellen (in de add-on zelf, menu *Smoobu*)
1. **API (boekingen):** maak in Smoobu onder *Instellingen → Geavanceerd → API-sleutels* een sleutel + secret aan en vul ze in.
   Sinds 31 oktober 2026 werkt de oude enkelvoudige sleutel niet meer; verzoeken worden nu met HMAC ondertekend.
2. **Webapp (check-in-gegevens):** klik *Inloggen bij Smoobu*. Er verschijnt een browser in de pagina (noVNC). Log in, vink *Remember me* aan
   en klik *Ik ben ingelogd*. Smoobu's reCAPTCHA maakt automatisch inloggen onmogelijk; je wachtwoord wordt niet bewaard, alleen de sessie.
   Verloopt de sessie, dan toont de add-on dat en log je opnieuw in.
3. Klik *Check-in-gegevens ophalen*.

## Geheugen (Raspberry Pi)
De browser (Chromium, plus Xvfb en x11vnc bij het inloggen) heeft ruim 300 MB nodig. Op een Pi met weinig RAM kan Home Assistant daardoor vastlopen.
- De add-on start de browser alleen als er genoeg vrij geheugen is (standaard **400 MB**; zie *Configuratie → min_free_memory_mb*, `0` zet de controle uit). Anders krijg je een melding met het vrije geheugen. Stop dan apps die je niet gebruikt of start Home Assistant opnieuw.
- Wordt het geheugen tijdens het gebruik kritiek (onder 100 MB), dan sluit de add-on de browser zelf af. De login of ophaalronde mislukt dan, maar Home Assistant blijft bereikbaar.
- Het login-venster sluit vanzelf na 8 minuten.

## Gegevens
Alles staat in de `/data`-map van de add-on (`settings.json`, `bookings.json`, `checkins.json`, `chrome-profile/`). Dat zijn persoonsgegevens
van gasten en een Smoobu-sessie: neem deze map niet mee in een gedeelde back-up zonder dat te willen.
De add-on heeft geen eigen poort; hij is alleen bereikbaar via het Home Assistant-paneel (ingress).

## Menu SIBA: doorgestuurd bijhouden
De add-on houdt zelf bij welke boekingen bij SIBA zijn ingediend (`/data/sent.json`, met automatische kopie `sent.bak.json`).
- **SIBA → Overzicht:** statistieken (klaar voor wachtrij, check-in onvolledig, in wachtrij, doorgestuurd, overgeslagen) en twee lijsten: **Klaar voor de wachtrij** (check-in compleet, met vinkjes) en **Check-in nog niet compleet** (om op te volgen, met de reden: deels ingevuld, nog niet ingevuld, geen check-in-link of nog niet opgehaald, en een knop om ze allemaal opnieuw uit Smoobu op te halen). Wat al in de wachtrij staat valt uit beide lijsten en staat onder *Wachtrij*. Daaronder een overzicht per maand.
- **SIBA → Config:** een bestaande lijst id's **eenmalig plakken** (overnemen), een datum **Tellen vanaf** voor oude boekingen, en een **back-up** als bestand (doorgestuurde en overgeslagen boekingen, *Tellen vanaf* en je eigen vertalingen). Dat bestand kun je op dezelfde pagina weer *terugzetten*; er wordt alleen aangevuld, bestaande gegevens blijven ongewijzigd.
- Per boeking (tab *Gegevens* of *Gasten*, of op het SIBA-overzicht): **Doorgestuurd**, **Overslaan** (niet nodig, bv. eigenaar of test) of **Weer openzetten**. Na een klik blijf je op dezelfde pagina.
- Een rood bolletje bij *SIBA* in het menu toont hoeveel boekingen nog door te sturen zijn. Het SIBA-overzicht toont alle boekingen met aankomst tot en met vandaag die nog niet doorgestuurd of overgeslagen zijn. In de lijst *Boekingen* filter je op SIBA-status.
- **SIBA → Wachtrij:** zet boekingen met een **compleet check-in** klaar om later in één keer door te sturen. Op SIBA → Overzicht vink je boekingen aan (bij een lange lijst toont *Alles tonen* ze allemaal, of zet *Alle N met compleet check-in in wachtrij zetten* ze in één klik allemaal in de wachtrij) (of kies je *In wachtrij* per boeking; via de tegel *Daarvan check-in compleet* zie je alleen de complete). De wachtrij zet de gegevens meteen om naar het SIBA-bestand (XML) en laat per boeking zien of dat lukt; een boeking die niet omgezet kan worden (bijvoorbeeld een onbekende nationaliteit of een ander documenttype dan paspoort) komt er niet in en je krijgt de reden te zien. Het bestand is te bekijken bij de boeking (tab *Gasten*) en in de wachtrij. Na het toevoegen krijg je twee aparte meldingen: groen met wat in de wachtrij staat, rood met per mislukte boeking de reden en een oplossing: een onbekend land of documenttype kun je meteen vertalen (de vertaling wordt bewaard, zichtbaar en te verwijderen bij SIBA → Config → *Eigen vertalingen*, en de boeking wordt opnieuw geprobeerd), dezelfde onbekende nationaliteit of hetzelfde documenttype bij meerdere boekingen verschijnt als één groep met één invoerveld (de vertaling geldt dan voor alle betrokken boekingen tegelijk), een ongeldige datum (zoals `180996`) of een ontbrekend veld kun je meteen corrigeren (bij een datum krijg je een voorstel, bv. 18.09.1996). Die correctie bewaart de add-on zelf (`overrides.json`, met back-up); Smoobu blijft ongewijzigd en de correctie blijft staan als je het check-in opnieuw ophaalt. Aangepaste velden zie je bij de gast met het label *aangepast*, met een knop om de aanpassingen ongedaan te maken. Een onvolledig check-in kun je ook opnieuw ophalen uit Smoobu. Na een oplossing blijven de andere meldingen gewoon staan, en een als doorgestuurd/overgeslagen gemarkeerde boeking kun je weer openzetten. Een boeking die je als doorgestuurd of overgeslagen markeert, verdwijnt uit de wachtrij. De knop *Alles doorsturen* staat er al maar is nog uitgeschakeld: **het doorsturen zelf komt in een volgende stap**.
- Deze lijst staat nergens anders. Home Assistant neemt de add-on-data mee in een gewone back-up.
- **Doorsturen:** op SIBA → Wachtrij zet *Alles doorsturen* (of *Alleen deze doorsturen*) de boekingen via de SIBA-webservice klaar voor verzending. Je krijgt eerst een bevestigingspagina met het aantal boekingen en de omgeving. Daarna verstuurt de add-on op de achtergrond elke boeking als apart bestand (SIBA weigert een bestand met een foute regel helemaal, zo blokkeert één foute boeking de rest niet). Vul eerst bij SIBA → Config → *SIBA-verbinding* je NIPC, establishment, **toegangssleutel (chave de acesso)** en het contact-e-mailadres in.
  - SIBA antwoordt **altijd met HTTP 200**, ook bij een fout. Alleen het antwoord `0` betekent aangenomen; anders staat er een foutcode met omschrijving in (bv. `51: Número de identificação fiscal inválido`). De add-on leest dat antwoord en markeert een boeking pas als doorgestuurd als SIBA `0` antwoordt. (De oude plugin keek alleen naar de HTTP-status: een fout leek dus gelukt.)
  - Een afgewezen boeking blijft in de wachtrij met de foutcode van SIBA en kan na het oplossen opnieuw verstuurd worden.
  - De foutcodes van SIBA worden herkend (o.a. 10/45 achternaam, 12 nationaliteit, 14 documentnummer, 15 documenttype, 16/17 land, 29 geboortedatum, 42 aankomst, 43 vertrek, 51/60 verbinding) en krijgen dezelfde oplossingen als de controle vooraf: een vertaling toevoegen, een waarde aanpassen of de verbinding controleren. Dezelfde fout bij meerdere boekingen los je in één keer op. Een onbekende code toont de tekst van SIBA en laat alle gegevens van die gast aanpassen. Na het opslaan staat de boeking weer klaar.
  - SIBA accepteert als documenttype alleen P, B of O; elke andere waarde geeft fout 15. Een eigen vertaling met een andere code wordt nu al vooraf geweigerd.
  - Bij een time-out of afgebroken verbinding is niet zeker of SIBA het bestand kreeg. Dan stopt de verzending en wordt die boeking **niet automatisch opnieuw** verstuurd (dubbele meldingen kunnen alleen per e-mail bij SIBA gecorrigeerd worden). Controleer in het SIBA-portaal onder *Entrega de Boletins → Consulta de Ofícios Emitidos* en kies in de wachtrij of het is aangekomen of opnieuw geprobeerd moet worden.
  - Het **verzendlog** onderaan de wachtrij bewaart per verzending het bestand en het antwoord van SIBA. Krijg je toch nog een foutmail van SIBA (die komt naar het contact-e-mailadres), zoek dan daar de boeking op.
  - **Testomgeving:** met de omgeving *Test* gaat alles naar de SIBA-testomgeving (fictieve eenheid, gegevens uit het voorbeeldprogramma op de SIBA-site) en wordt niets als doorgestuurd gemarkeerd.
  - Wat SIBA verwacht en de add-on automatisch doet: namen in hoofdletters met alleen toegestane tekens (Ü→U, ’), documentnummer alleen 0-9 en A-Z (max. 16), landcodes uit de officiële SIBA-lijst (**Duitsland is `D`**, niet `DEU`), documenttype `P` (paspoort), `B` (identiteitskaart) of `O` (ander), geboortedatum vóór vandaag en aankomst tot en met vandaag. Wat omgezet wordt, zie je als waarschuwing bij de boeking.
