# Data files (versioned)

`india-boundary.geojson` — India outline used to reject coordinates that are not in India (MASTER §11.5, A52, C72).
Source: Natural Earth 1:10m Admin 0 countries, from the `world-atlas` npm package 2.0.2 (ISC licence; Natural Earth data is
public domain), country id 356, decoded from TopoJSON to a GeoJSON MultiPolygon ([lng, lat]).
Natural Earth draws de-facto borders and simplifies coastlines, so the API also accepts points within 5 km of the outline
(coastal towns, islands). This is only a guardrail; whether we deliver somewhere is decided by the service area.
To update: replace the file with a newer extract and run `npm run test:unit -w apps/api` (INDIA-* tests).
