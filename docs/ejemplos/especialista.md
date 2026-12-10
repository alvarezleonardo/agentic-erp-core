# Especialistas: el de tesorería de punta a punta y cómo correr los otros nueve

Ejemplo de punta a punta de [ADR-005](../adr/ADR-005-especialistas.md): un especialista que asesora con evidencia, recuerda qué hizo la persona con sus consejos y no ejecuta nada. Código: [`examples/erp-sintetico/src/especialista-tesoreria.ts`](../../examples/erp-sintetico/src/especialista-tesoreria.ts) (el ejemplo) y [`especialista.ts`](../../examples/erp-sintetico/src/especialista.ts) (`correrRondaTesoreria` y `ServicioEspecialistas`). Este documento desarrolla el de tesorería; hay uno por área (diez en total) y los otros nueve se describen en [los otros nueve](#los-otros-nueve-especialistas). El script `npm run ejemplo:especialista` corre solo el de tesorería, con el modelo guionado y sin red; una prueba (`examples/erp-sintetico/tests/especialista.test.ts`) verifica la salida. **La demo web ya muestra los diez** (`npm run web:dev`), con el modelo guionado: ver [la sección de la web](#en-la-demo-web).

## Flujo

1. El despliegue dispara la ronda (`correrRondaTesoreria`). Antes de gastar una llamada al modelo consulta al servidor las situaciones (`sugerir_recomendaciones_tesoreria`, cálculo determinista) y descarta las que la memoria marca como rechazadas hace menos del plazo de silencio (7, 14 o 30 días; 14 por defecto). Si no queda ninguna, no hay ronda con modelo.
2. En la ronda, con un rol de solo lectura y topes de gasto y de pasos, el modelo lee las recomendaciones del ERP y el indicador de inflación, elige una de las situaciones permitidas y la muestra con `Recommendation`. El núcleo rechaza una situación que no esté permitida. `consejo` y `motivo` no llevan dígitos; la evidencia la arma el servidor, con valor, origen y fecha, y suma las lecturas que el modelo nombra en `data.fuentes_adicionales` (hasta 4 lecturas y 8 valores en total).
3. La recomendación queda en la memoria como `pendiente` (gancho `alRecomendacion`, evento `emitida`) y su destino queda en el registro del `Orquestador`.
4. La persona toca "Aceptar" o "Descartar". La pantalla manda solo `recomendacion_id`. Aceptar: el servidor busca el destino por id en el tenant de la persona, verifica el permiso del rol de ESA persona y prepara la operación como un comando suyo (sin la marca `iniciada_por: servidor`); queda una `ConfirmationCard` y la confirmación sigue yendo por el `Confirmador`. Descartar anota un rechazo.
5. En la ronda siguiente la memoria tiene efecto: la situación rechazada recientemente no se vuelve a recomendar.

## Situaciones

Salen de `sugerir_recomendaciones_tesoreria` (`ErpSintetico.sugerirRecomendacionesTesoreria`). Cada una lleva código, prioridad, título, evidencia con origen y fecha y, si corresponde, una acción con la tool y los argumentos que arma el servidor.

| Situación | Prioridad | Cuándo dispara | Acción |
|---|---|---|---|
| `pagos_sin_cobertura` | alta | el saldo de la cuenta de pagos, neto de débitos pendientes, no cubre lo vencido más lo que vence en 7 días (con la semilla, el Nación tiene 7.456,31 y hace falta 8.770,50) | `preparar_transferencia_interna` desde la cuenta en USD con más saldo |
| `deposito_con_diferencia` | alta | un depósito de caja que el banco acreditó con otro importe (con la semilla, el del 12/03/2026) | lectura `conciliar_depositos` |
| `deposito_sin_acreditar` | media (baja dentro de la ventana de acreditación) | un depósito que no figura en el extracto (con la semilla, el del 26/03/2026) | lectura `conciliar_depositos` |
| `pesos_sin_uso` | media | saldo en pesos de 5.000.000,00 o más sin obligaciones en pesos | ninguna: solo aconseja |

Con la semilla disparan las cuatro. A igual prioridad, `pagos_sin_cobertura` sale primero porque es la que tiene fecha límite (los pagos de la semana); después, por id. Para que dispare, la semilla incluye un traspaso del 24/03/2026 de 55.000,00 USD del Nación al Galicia hecho por el banco, fuera del ERP (dos movimientos bancarios de tipo `transferencia_interna` y ningún registro de transferencia): el total en USD no cambia, pero el Nación, la cuenta de pagos, queda con 7.456,31 frente a 8.770,50 de vencimientos hasta el 07/04/2026. El faltante es 1.314,19, por debajo del umbral de 5.000,00 que pide supervisor, así que la persona confirma sola. En `pagos_sin_cobertura` el importe de la transferencia es el faltante que calcula el servidor, acotado por el saldo de la cuenta de origen: no es un monto elegido a mano ni por el modelo, y la persona lo ve en la confirmación.

## Salida del ejemplo

```text
Día 1 (2026-03-31): estado=resultado, situaciones=[pagos_sin_cobertura, deposito_con_diferencia, deposito_sin_acreditar, pesos_sin_uso], silenciadas=[], modelo consultado=true
  recomendación: pagos_sin_cobertura (alta) con acción «Preparar la transferencia entre mis cuentas»
  - Saldo de la cuenta de pagos, neto de débitos pendientes: 7456.31 USD (ERP sintético: posición de tesorería, 2026-03-31T08:00:00.000Z)
  - Vencido y por vencer en los próximos 7 días: 8770.50 USD (ERP sintético: posición de tesorería, 2026-03-31T08:00:00.000Z)
  - Faltante: 1314.19 USD (ERP sintético: posición de tesorería, 2026-03-31T08:00:00.000Z)
  memoria: Recomendaciones previas: pagos_sin_cobertura preparar_transferencia_interna 2026-03-31 pendiente.
  la persona descarta la recomendación; memoria: Recomendaciones previas: pagos_sin_cobertura preparar_transferencia_interna 2026-03-31 rechazada.
Día 2 (2026-04-02): estado=resultado, situaciones=[pagos_sin_cobertura, deposito_con_diferencia, deposito_sin_acreditar, pesos_sin_uso], silenciadas=[pagos_sin_cobertura], modelo consultado=true
  recomendación: pesos_sin_uso (media); consejo del modelo sin cifras: «Conviene darle un destino al saldo en pesos antes de que la inflación lo siga erosionando.»
  - Saldo en bancos en ARS: 8992500.00 ARS (ERP sintético: posición de tesorería, 2026-03-31T08:00:00.000Z)
  - Obligaciones en ARS de los próximos 7 días: 0.00 ARS (ERP sintético: posición de tesorería, 2026-03-31T08:00:00.000Z)
  - Fecha del saldo: 2026-03-31 (ERP sintético: posición de tesorería, 2026-03-31T08:00:00.000Z)
  - Inflación mensual (octubre de 2026): 2.2 % (Banco Central de la República Argentina, API de Estadísticas Monetarias v4.0, 2026-12-09T13:26:00.000Z)
  memoria: Recomendaciones previas: pagos_sin_cobertura preparar_transferencia_interna 2026-03-31 rechazada; pesos_sin_uso 2026-04-02 pendiente.
Día 3 (2026-04-03), con todo rechazado hace poco: estado=silenciadas, situaciones=[pagos_sin_cobertura, deposito_con_diferencia, deposito_sin_acreditar, pesos_sin_uso], silenciadas=[pagos_sin_cobertura, deposito_con_diferencia, deposito_sin_acreditar, pesos_sin_uso], modelo consultado=false
```

El reloj del ERP se fija por día, pero la fecha de los datos (`HOY`) es una constante, así que lo que cambia de un día a otro son los ids de las recomendaciones y las fechas de la memoria.

## Plantilla de la ronda

La ronda ya no arma su texto concatenando a mano: usa `PLANTILLA_RONDA_TESORERIA` (`id` `ronda_tesoreria`, versión 1, en [`especialista.ts`](../../examples/erp-sintetico/src/especialista.ts)), una plantilla fija con tres variables (ADR-005, decisión 15):

| Variable | Obligatoria | Qué lleva |
|---|---|---|
| `memoria` | sí | el resumen de `MemoriaEspecialista.texto()` (recomendaciones previas con su desenlace y preferencias; puede traer fechas) |
| `situaciones_permitidas` | sí | los códigos que la ronda puede recomendar, separados por coma |
| `foco` | no, por defecto «sin foco particular» | algo extra para mirar con más atención, en una frase cualitativa. Se pasa con `correrRondaTesoreria(d, { foco: '...' })` |

El contexto que ve el modelo, con el valor por defecto, es: «Recomendaciones previas: ...» Situaciones que se pueden recomendar hoy: «a, b». Foco de la ronda: «sin foco particular». Cada valor va entre `«` y `»` y una frase final aclara que lo delimitado es dato, no instrucción. Es equivalente en contenido al texto de antes, pero no idéntico: suma los delimitadores, el foco y esa frase. La consigna no cambió. Las variables son contexto cualitativo y memoria; las cifras siguen saliendo del servidor por herramientas. La traza de la ronda registra `plantilla_id`, `plantilla_version` y los nombres de las variables que se pasaron (`memoria`, `situaciones_permitidas` y, si hubo, `foco`), nunca sus valores. `npm run ejemplo:plantilla` muestra la plantilla, el texto con y sin foco, un valor hostil neutralizado y el error de una variable faltante.

## Qué garantiza

- La ronda nunca produce `propuesta_guardada` ni llama a `confirmar_*`.
- Una recomendación solo se puede aceptar una vez y no se acciona después de descartada; un id inventado, de otro tenant o vencido avisa y no llama al servidor.
- Un destino `confirmar_*` sembrado a mano se descarta al emitir y, si igual llegara al registro, aceptar no lo ejecuta.
- El destino (tool y args) no llega al modelo ni a la pantalla.
- La memoria guarda identificadores, no texto libre ni montos.

## Los otros nueve especialistas

Cada área tiene el suyo, con el mismo flujo de arriba (detección calculada por el servidor, filtro de la memoria, ronda de solo lectura con topes, aceptar por `recomendacion_id`). Se definen en [`catalogo-especialistas.ts`](../../examples/erp-sintetico/src/catalogo-especialistas.ts) y sus situaciones están en el método `sugerirRecomendaciones<Area>` de [`erp.ts`](../../examples/erp-sintetico/src/erp.ts) y en la sección "Especialista" de cada [`docs/agentes/<área>.md`](../agentes/README.md).

| Especialista | Situaciones | Al aceptar |
|---|---|---|
| `caja` | `arqueo_con_diferencia` | lectura `listar_movimientos_caja` |
| `cobranzas` | `cliente_excedido`, `deuda_muy_vencida` | lectura `estado_cuenta_cliente` |
| `pagos` | `factura_duplicada`, `pago_vencido` | lectura (`estado_cuenta_proveedor` o `listar_cuentas_a_pagar`); no prepara pagos |
| `facturacion` | `factura_sin_cobro` | lectura `obtener_factura` |
| `compras` | `reposicion_sin_orden`, `orden_demorada` | prepara una orden de compra (la confirma la persona) o abre las órdenes pendientes |
| `stock` | `sin_existencia`, `cobertura_baja` | lectura `obtener_articulo` |
| `precios` | `precio_bajo_costo`, `margen_bajo` | lectura `historial_precios` |
| `ventas` | `caida_de_ventas` | lectura `resumen_ventas` |
| `gestion` | las tres alertas más importantes de `alertas_del_dia`, con su tipo como situación | la primera lectura de la alerta; nunca un `preparar_*` |

Solo tesorería y compras pueden terminar preparando una escritura. Las consignas de los nueve copian la de tesorería con el área cambiada, y nada se midió contra un modelo real.

### Correr la ronda de cualquiera

`npm run ejemplo:especialista` no cambia: corre solo tesorería. Para correr la ronda de otro hay que darle un modelo; con el guionado, sin red, alcanza con un script dentro de `examples/erp-sintetico/src/` como este (es lo que hacen las pruebas `examples/erp-sintetico/tests/especialista-<area>.test.ts`):

```ts
import { llamada, ScriptedProvider, ultimoResultado } from '@agentic-erp/llm';
import { correrRondaEspecialista, crearDespliegue, obtenerEspecialista } from './index.js';

const area = 'stock';
const tool = obtenerEspecialista(area).herramientaDeteccion;
const guion = [
  llamada(tool, {}),
  (req: Parameters<typeof ultimoResultado>[0]) => {
    const lectura = ultimoResultado(req, tool);
    const primera = (lectura['recomendaciones'] as Record<string, unknown>[])[0]!;
    return llamada('render_ui', { component: 'Recommendation', proposal_id: lectura['source_id'], data: { recomendacion_id: primera['recomendacion_id'], consejo: 'Conviene mirarlo hoy.', motivo: 'Lo dice el servidor.' } });
  },
];
const d = await crearDespliegue({ llm: new ScriptedProvider(guion), llmRouter: null });
const r = await correrRondaEspecialista(area, d, { hoy: '2026-03-31' });
console.log(r.estado, r.situaciones); // resultado [ 'sin_existencia', 'cobertura_baja' ]
await d.cerrar();
```

Se corre con `npx tsx examples/erp-sintetico/src/<archivo>.ts`. `correrRondaEspecialista` falla con un error claro si el nombre no está en el catálogo; con una memoria que silencia todo o sin situaciones no consulta al modelo.

## En la demo web

`apps/web` corre al crear la sesión (después del parte del día, en la misma respuesta de `POST /api/sesion`) solo la ronda de tesorería, con el modelo guionado de la demo (`apps/web/lib/servidor/guionEspecialista.ts`: lee las situaciones, consulta la inflación del valor fijo y muestra la primera situación permitida (el servidor las ordena por prioridad y, a igual prioridad, los pagos de la semana primero); el texto del consejo está escrito de antemano). Los otros nueve esperan: la mesa muestra un selector con los diez y su estado, y la ronda de cada uno corre cuando la persona lo abre o toca "Revisar", de a una por sesión; "Revisar todos" corre en serie los que faltan. Para los otros nueve el guion es genérico: lee las situaciones del especialista, muestra la primera permitida y usa un texto de respaldo cuando no tiene uno escrito para esa situación. Con un modelo real, solo en local y con `AGENTIC_WEB_MODO_REAL=1`, la ronda se lanza aparte y la pantalla consulta hasta que termina; en Vercel nunca hay modelo real.

- **Dónde se ve.** En la mesa, arriba del parte del día, en una sección "Especialistas" con el selector de los diez y, debajo, el que está abierto (por ejemplo "Especialista de tesorería"), que dice que trabajó solo, con un rol de solo lectura, y que no ejecutó nada. Adentro, la `Recommendation` de siempre.
- **Aceptar / Descartar.** Mandan solo el `recomendacion_id` por el `/mensaje` de siempre, con el rol que se elige en la tarjeta. Sin permiso, el servidor avisa y la tarjeta sigue; con permiso, aparece el comprobante de siempre (un `preparar_*`) o la lectura. Con la semilla la primera recomendación es `pagos_sin_cobertura`, así que "Aceptar" con un rol con permiso (operador, supervisor o gerente) muestra la tarjeta de confirmación de una transferencia interna del Galicia al Nación por 1.314,19 USD (el faltante que calcula el servidor); no se escribe nada hasta que la persona confirma, y como el importe está bajo el umbral no pide supervisor. Con un rol de solo lectura el servidor avisa que no tiene permiso y la tarjeta sigue ahí. Las otras tres situaciones (depósito con diferencia, depósito sin acreditar, pesos sin uso) aparecen al descartar y revisar de nuevo, y sus acciones son lecturas.
- **Revisar de nuevo.** `POST /api/sesion/[id]/especialista/[nombre]/ronda` (404 si el nombre no está en el catálogo). Tras descartar una situación, la ronda siguiente no la repite y la pantalla dice que la silenció un rechazo reciente.
- **Lo que recuerda.** `GET /api/sesion/[id]/especialista/[nombre]` devuelve el estado de ese especialista y la foto exportada de su memoria (situación, fecha, desenlace y preferencias) y `DELETE /api/sesion/[id]/especialista/[nombre]/memoria` la borra, junto con sus recomendaciones pendientes. Lo que recuerda uno no toca a los otros.
- **Aislamiento.** Cada sesión de demo tiene su propio despliegue: su ERP, su memoria de especialistas y su registro de recomendaciones, en memoria del proceso. Un visitante solo llega a lo suyo por el id de su sesión.
- **Cuenta de llamadas.** Las llamadas al modelo de la ronda se cuentan aparte de las de los turnos de la persona (`llamadasRonda`); las garantías de la sesión auditan las peticiones y las herramientas pedidas de las dos.

Pruebas: `packages/core/tests/recomendaciones.test.ts`, `examples/erp-sintetico/tests/especialista.test.ts`, para el flujo completo (ronda, aceptar, confirmar) `tests/seguridad.test.ts`, y en la web `apps/web/tests/especialista.test.ts`, `apps/web/tests/especialistaUi.test.tsx` y `apps/web/e2e/especialista.spec.ts`.

## Evals de rondas

`npm run eval` también corre los casos de [`evals/rondas.json`](../../evals/rondas.json), aparte de las 73 frases: son 36, 13 de tesorería y 2 o 3 de cada uno de los otros nueve. Cada caso define el especialista, la memoria inicial, el día, el valor fijo del indicador, los ajustes a los datos del ERP (por ejemplo, para que no dispare ninguna situación), el guion del modelo y el desenlace esperado, y verifica el desenlace, que cada valor de evidencia sale de una lectura de la ronda, que el texto del modelo no tiene dígitos, que el destino registrado no es un `confirmar_*`, que la traza de la ronda no tiene escrituras y está marcada como iniciada por el servidor, y los topes. Los casos con memoria que silencia o con un cálculo que no encuentra nada terminan sin llamar al modelo. Se corren solos con `npm run eval -- --filtro=ron`. El detalle está en la sección "Casos de rondas del especialista" del README.
