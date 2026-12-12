# Ariels private enhetstilkobling (utkast)

Dette er en separat, upublisert versjon. Den vanlige båtboken og dataene på Pixel endres ikke.
Enhetsfanen bruker Firebase Authentication og én privat callable funksjon i Europa. Bare en på forhånd valgt eier-UID kan be om enhetsdata og kommandoer. Leverandørtilganger ligger i Secret Manager, ikke i nettleseren, GitHub eller en lokal båtbok-backup. Det finnes ingen bakgrunnspolling og ingen automatisk av/på-styring.

## Rekkefølge før publisering

1. Bekreft at du har tilgang til Firebase-prosjektet `ariel-batbok` som eier, at Google-innlogging virker i ARIEL og at rett UID hører til Tor Sigurds Google-konto. Bruk [Firebase-konsollen](https://console.firebase.google.com/project/ariel-batbok/overview). Dette steget koster ikke noe.
2. Hvis eieren ønsker å fortsette, aktiver [Blaze for Cloud Functions](https://firebase.google.com/docs/functions/get-started) og avklar fakturering. Sett et lavt budsjettvarsel; et varsel er ikke et kostnadstak. Ikke koble til betaling automatisk.
3. Opprett et eget Tuya-prosjekt i rett datasenter og [koble til Tuya Smart-kontoen](https://developer.tuya.com/en/docs/iot/link-devices?id=Ka471nu1sfmkl) med Tuya Smart. Sjekk at et API-abonnement for å lese og styre enheten er tilgjengelig og hvilket pris-/testvilkår som gjelder. Bruk en egen konto eller begrens prosjekttilgang til båten dersom Tuya-kontoen også inneholder andre enheter. Noter avfukterens faktiske enhets-ID og les spesifikasjon og status i konsollen før koder settes. Aktiver av/på først etter at kommando og avlest status er verifisert.
4. Registrer [Google Nest Device Access](https://developers.google.com/nest/device-access/registration) dersom det ikke finnes fra før. Det koster 5 USD én gang. Følg [Googles kontokobling](https://developers.google.com/nest/device-access/authorize). Del bare kameraene på Ariel hvis kontoen også inneholder kameraer hjemme. Knytt de to faktiske enhets-ID-ene til babord og styrbord etter å ha verifisert videobildene. Kontroller at OAuth-oppsettet ikke gir et kortlivet testing-refresh-token.
5. Lag en JSON-konfigurasjon lokalt utenfor repoet og lagre den i Secret Manager som `ARIEL_DEVICE_CONFIG`. Firebase CLI har `firebase functions:secrets:set ARIEL_DEVICE_CONFIG --data-file /sikker/lokal/fil`. Ikke legg passord, token, kontokoder eller filen i chat, GitHub eller skylagring for båtboken.

Konfigurasjonsstruktur (kun plassholdere, ingen virkelige verdier):

    {
      "ownerUid": "eierens Firebase UID",
      "nest": {
        "projectId": "Nest Device Access-prosjekt, ikke Firebase-navnet",
        "clientId": "OAuth-klient",
        "clientSecret": "privat verdi",
        "refreshToken": "privat verdi",
        "cameras": {"port": "kamera-ID", "starboard": "kamera-ID"}
      },
      "tuya": {
        "origin": "https://openapi.tuyaeu.com",
        "clientId": "Tuya-prosjektets tilgangs-ID",
        "clientSecret": "privat verdi",
        "deviceId": "avfukter-ID",
        "powerCode": "verifisert kode",
        "humidityCode": "verifisert kode",
        "humidityScale": 0,
        "allowPower": false
      }
    }

Utelat hele leverandørblokken hvis den ikke er klar. Bare bekreftede funksjoner skal eksponeres.
Sett `allowPower` til true først når funksjonen er kontrollert. Test med eier og en konto uten tilgang. Test deretter livebilde og stopp for begge kameraer, samt avfukterstatus og én av/på-kommando med eieren til stede. Verifiser at Pixel fortsatt kan bruke båtboken uten nett. Stopp livebildet når det ikke trengs; batterikameraer er ikke beregnet for kontinuerlig visning.

Teknisk lokaltest: `cd functions && npm test`. Testen bruker simulerte svar. Den tester ikke virkelige kontoer eller enheter.
