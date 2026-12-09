# Memoria del especialista

Ejemplo de `MemoriaEspecialista` y `AlmacenEspecialistasArchivo` del núcleo (ver [ADR-005](../adr/ADR-005-especialistas.md), decisiones 6 y 7). **Todavía ningún agente ni el `Orquestador` la usan**: es la pieza de memoria sobre la que se van a construir los especialistas. Código en [`examples/erp-sintetico/src/memoria-especialista.ts`](../../examples/erp-sintetico/src/memoria-especialista.ts); se corre con `npm run ejemplo:memoria` y una prueba (`examples/erp-sintetico/tests/memoria-especialista.test.ts`) verifica esta salida.

## Qué guarda y qué no

- Las últimas 50 recomendaciones (`MAX_RECOMENDACIONES_RECORDADAS`): `id`, `situacion` (un código, no texto), `tool` opcional, `fecha` (AAAA-MM-DD) y `desenlace` (`pendiente`, `aceptada`, `rechazada`, `ignorada` o `vencida`).
- Preferencias de un conjunto cerrado de claves y valores que declara quien construye la memoria; lo que no está en el conjunto se rechaza.
- Todo valor es un identificador sin espacios ni signos. No guarda texto libre, montos, motivos, usuarios, tokens ni `source_id`. Al restaurar o cargar una foto se descarta lo que no cumple, así que un archivo manipulado no puede meter texto al contexto del agente.

## Salida del ejemplo

```text
preferencia fuera del conjunto aceptada: false
resumen para el contexto: Recomendaciones previas: caja_baja preparar_transferencia_interna 2026-12-01 rechazada. Preferencias: detalle=breve.
rechazada hace menos de 14 días (hoy 2026-12-09): true
rechazada hace menos de 7 días (hoy 2026-12-09): false
después de borrar: no hay foto
```

## Reglas del almacén

- Clave `(tenant, especialista)`; ambos ids se validan (`[A-Za-z0-9_-]`, hasta 64 caracteres), así que no hay path traversal. El archivo queda en `<dir>/<tenant>/<especialista>.json` con permisos 0600 y se escribe de forma atómica (archivo temporal y `rename`).
- `cargar` valida la forma, rechaza una versión desconocida y rechaza una foto cuyo `tenant` o `especialista` no coincide con la clave pedida. Un archivo corrupto lanza un error: no se confunde con "no existe".
- La persona puede ver la memoria (`exportar()`) y borrarla (`borrar()` en la memoria, `borrar` en el almacén).
- La limpieza de fotos viejas es del adaptador (`guardadoEn` ayuda). Con varias instancias hay que implementar `AlmacenEspecialistas` sobre la base que ya se tenga.
