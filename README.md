# Skriveklar

Dansk skriftlig fremstilling i 9. klasse. Appen indeholder 38 skriveguider med eksempler, oplæsning, kladder og print.

Åbn [index.html](index.html) i en browser. Du kan også starte en lokal webserver i projektmappen med `python3 -m http.server 8000 --bind 127.0.0.1` og åbne http://127.0.0.1:8000. Der er intet byggetrin.

## Opslagssider på prøve

Reportage, nyhedsartikel og debatindlæg vises som én samlet side med byggesten, to hele eksempler og links til ægte tekster. De har ét skrivefelt, og skrivetjek og AI ligger for sig under Træning. Indholdet står i `references` i index.html. De øvrige 35 typer har fire felter.

## Kladder

Hver teksttype har sin egen kladde i browserens lager. Er siden åben i flere faner, viser den altid den nyeste tekst. Findes der to forskellige udgaver, gemmer siden begge, og eleven vælger selv.

## Test

Testene kører i en rigtig browser og kræver Node.js. De bruges kun under udvikling. Siden selv kræver ingen installation.

```
npm ci
npx playwright install chromium
npm test
```

## Gennemgang af version 7

Læs [testen af 38 fiktive besvarelser](reports/Skriveklar-AI-test.html). Den lille lokale models første råd pegede ikke direkte på det manglende krav i nogen af de 23 tekster med en bevidst mangel. Brug rådene som forslag, og tjek opgaven selv. Den større WebGPU-model indgår ikke i testen.

Appens egne HTML-, CSS- og JavaScript-kilder ligger i index.html. De tre store blokke med typen application/octet-stream sidst i filen er indlejrede biblioteker til modelkørsel. Selve modelvægtene hentes separat ved første brug af AI.

Til kodegennemgang kan man læse filen frem til den første af de tre blokke. Start med funktionerne instruct, renderJudgement og aiSimple. Følg en besvarelse fra opgavetekst til valg af citat og det råd, eleven ser. Undersøg også, om navnene fra øveopgaver dukker op, når eleven bruger sin egen opgave.
