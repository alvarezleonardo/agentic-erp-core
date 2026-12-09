# @agentic-erp/indicadores

Servidor MCP de solo lectura con indicadores económicos externos. Hoy ofrece una tool, `consultar_indicador`, con la inflación mensual y la interanual de Argentina. Es el paso 4 de [ADR-005](../../docs/adr/ADR-005-especialistas.md) (decisiones 10, 11 y 12).

Estado: **ningún agente lo usa todavía**. Se une con `ClienteCompuesto` junto al servidor de un ERP, pero no está en las tools de ningún agente.

## Qué hace

- `consultar_indicador({ contexto, indicador })`, con `indicador` de una lista cerrada: `inflacion_mensual` o `inflacion_interanual`. Cumple [`CONTRACT.md`](../mcp-contract/CONTRACT.md): `contexto` requerido, prefijo de lectura, pasa `verificarConformidad`.
- Devuelve la forma de métricas del contrato (`periodo`, `kpis`, `fuente { origen, actualizado_en }`), que `KpiTiles` dibuja sin cambios, y además: `indicador`, `serie_id`, `unidad`, `fuente_url`, `fecha_consulta`, `procedencia` (`en_vivo`, `cache` o `valor_fijo`) y `viejo`.
- Solo devuelve números, fechas y valores de listas cerradas. Cualquier campo de texto de la respuesta remota se descarta: la salida no puede llevar instrucciones inyectadas.
- `actualizado_en` y `fecha_consulta` son el momento en que se obtuvo el dato. La fuente no informa su fecha de publicación y no se inventa: el período (`periodo`) sale de la fecha del dato.

## Por defecto no usa la red

Sin configuración, responde con el valor guardado en [`src/valores-fijos.json`](src/valores-fijos.json), capturado el 09/12/2026 de la API del Banco Central: octubre de 2026, 2,2 % mensual (serie 27) y 33,1 % interanual (serie 28). Es lo que usan las pruebas, los evals y la demo.

```bash
npm run ejemplo:indicadores   # consulta los dos indicadores por MCP e imprime la respuesta
```

## Activar la consulta en vivo

Es opcional y explícita, por variable de entorno o por opción:

```bash
INDICADORES_EN_VIVO=1 npm run ejemplo:indicadores
```

```ts
import { crearServidorIndicadores } from '@agentic-erp/indicadores';
const { servidor } = crearServidorIndicadores({ enVivo: true, timeoutMs: 5000, ttlMs: 6 * 3_600_000 });
```

Consulta `https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/{id}` (id 27 inflación mensual, 28 interanual) sin clave. La versión de la API está fijada en una constante porque el Banco Central dio de baja las anteriores. La respuesta se valida de forma estricta (forma, tipos, serie, fechas reales y rangos razonables) y de ella solo se conservan la fecha y el valor del dato más reciente.

También se puede inyectar `fetch` (pruebas) o pasar una `fuente` propia.

## Cuando la fuente no contesta

- Dentro de `ttlMs` (6 horas por defecto) se reutiliza el último valor sin consultar: `procedencia: "cache"`.
- Si la consulta falla (red, timeout, error HTTP o respuesta inválida) y hay un último valor bueno guardado en el proceso, se responde con él, con `procedencia: "cache"` y `viejo: true`.
- Si nunca hubo un valor bueno, error del contrato `FUENTE_NO_DISPONIBLE`. No se inventa un valor ni se cae al valor fijo.

El último valor bueno vive en memoria del proceso; no se persiste.

## Punto de extensión

`FuenteIndicador` (`consultar(indicador): Promise<LecturaIndicador>`) es la interfaz de una fuente. `FuenteBcra` y `FuenteFija` la cumplen. Pendiente: una fuente de respaldo con el archivo público de IPC del INDEC.

## Aviso sobre la fuente

Los datos son del Banco Central de la República Argentina. Su uso permite reutilizar la información citando la fuente; para un uso comercial pide autorización previa, y aclara que no constituye asesoramiento financiero. Este proyecto la usa como demostración. Si vas a usarla en un producto, revisá los términos vigentes del organismo.
