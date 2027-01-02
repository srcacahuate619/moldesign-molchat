<p align="right"><a href="README.md">English</a> · <strong>Español</strong></p>

# MolChat Agent

[![CI: tests, evidence and Docker](https://github.com/srcacahuate619/moldesign-molchat/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/srcacahuate619/moldesign-molchat/actions/workflows/ci.yml?query=branch%3Amaster)
[![Licencia: GPL-3.0-or-later](https://img.shields.io/badge/Licencia-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Voz: TinyASR offline](https://img.shields.io/badge/Voz-TinyASR%20offline%20(~33%20MB)-a855f7.svg)](#dictado-de-voz-offline-tinyasr-nativo)
[![Plataformas: Windows · Linux · Docker](https://img.shields.io/badge/Plataformas-Windows%20%C2%B7%20Linux%20%C2%B7%20Docker-3fb950.svg)](#prueba-sin-claves-del-flujo-aprobado)

**De voz o texto a una corrida auditable de química computacional — con fronteras explícitas de aprobación, cero escrituras silenciosas y entregables verificables.**

MolChat es el arnés de agente independiente (`GPL-3.0-or-later`) que opera [MolDesign](https://github.com/srcacahuate619/moldesign-app) a través de un puente estricto de anfitrión (`SSE` + `postMessage` + HTTP en loopback). Convierte una hipótesis dictada o escrita sobre moléculas candidatas en un plan estructurado, coordina el docking y las auditorías dentro de MolDesign bajo modos de aprobación explícitos y entrega un cuaderno de laboratorio determinista (`.md` / `.pdf`) y un ZIP con huellas SHA-256.

**▶ [Ver demo de 3 minutos](https://www.youtube.com/watch?v=luRIXlqWy6I)** (en inglés) · **[Benchmark de fiabilidad](benchmarks/README.md)** · **[Contrato de acciones de host](docs/HOST_CONTRACT.md)** · [Kit en español](kit/es/README.md) · [Arquitectura](docs/ARQUITECTURA.md) · [CI](https://github.com/srcacahuate619/moldesign-molchat/actions/workflows/ci.yml)

<p align="center">
  <img src="docs/media/molchat-voice-eval.gif" alt="Piloto automático de MolChat 1.0.4 operando la pestaña Evaluación de MolDesign desde dictado de voz offline" width="880" />
  <br />
  <sub><em>MolChat 1.0.4 operando la pestaña Evaluación de MolDesign desde dictado de voz offline (TinyASR): marco de piloto automático, carga secuencial (Ibuprofeno → Fluoxetina) y controles AutoDock Vina + PoseBusters sobre el receptor verificado 8T69 (VMAT2).</em></sub>
</p>

---

## Novedades en 1.0.4

- **Dictado de voz nativo 100 % offline (`TinyASR` por `ctypes`, ~33 MB):** corre en local mediante `libtinyasr.so` (Linux), `tinyasr.dll` (Windows) o `libtinyasr.dylib` (macOS) con Silero VAD y modelo multilingüe (`en-es-it-pt.tzf`) — **sin enviar audio a la nube, sin API de voz del navegador y sin Node.js**. Antes de cargar la librería nativa se verifica su SHA-256 contra `<librería>.sha256`.
- **Normalizador químico v2.1 y permisos de micrófono sincronizados:** corrige términos químicos, fármacos y nombres de dianas durante el streaming PCM a 16 kHz + pasada final completa; el micrófono es estrictamente opt-in y sincronizado entre el menú del micrófono, Ajustes y el anfitrión (`403` desde el servidor si está apagado y aborto inmediato de sesiones activas al revocar permiso).
- **Tres modos explícitos de ejecución (`Pedir revisión` · `Asistido` · `Turbo`):** añade el modo intermedio **Asistido** (auto-ejecuta pasos locales seguros en la interfaz, pero sigue pidiendo confirmación antes de planes multipaso o descargas externas), una muesca flotante compacta sobre Enviar y un aviso de Turbo cerrable con `×`.
- **Rutas claras entre pestaña Evaluación y lotes (Batch):** respeta las peticiones explícitas de trabajar *«en la pestaña Evaluación»* (iterando sin inventar umbrales de energía cuando el usuario no dio ninguno, con etiquetas honestas y un único botón de descarga del cuaderno PDF) y soporta cribados **Batch** conducidos por el anfitrión con la misma animación de piloto automático.
- **Selección fiable de receptores privados y estabilidad SSE en WebKitGTK:** selecciona receptores de *Tus receptores* o del catálogo al primer intento, elimina botones duplicados de PDF, comunica avisos científicos críticos de forma proactiva y vacía el búfer SSE periódicamente para evitar bloqueos en WebKitGTK (Linux).

<p align="center">
  <img src="docs/media/fig-voice-and-modes.svg" alt="Tubería de voz offline de MolChat 1.0.4 y tres modos explícitos de aprobación" width="880" />
</p>

---

## Verificación medida y evidencia de benchmarks

Cada cifra proviene directamente de la matriz de CI del repositorio (`Python 3.11` y `3.12`, `Node 22`, `Docker --network none`) y de artefactos sellados con SHA-256 (`benchmarks/verify_artifacts.py`):

<p align="center">
  <img src="docs/media/fig-verification-suite.svg" alt="Matriz de verificación medida de MolChat 1.0.4" width="880" />
</p>

| Evidencia | Resultado medido | Reproducir / inspeccionar |
|---|---|---|
| **Suite Python (`pytest`)** | **1.299** pruebas recolectadas (`67` de voz; CI `9/9` en verde) | `PYTHONPATH=src:. pytest -q` |
| **Pruebas de interfaz y puente (`Vitest`)** | **25** archivos · **148/148** aprobadas | `npm --prefix ui test` |
| **Conformidad de adaptadores** | **126/126** aprobadas (contratos MolDesign y Molcy) | `PYTHONPATH=src:. python -m conformance.runner` |
| **Benchmark sin claves del arnés** | **220/220** comprobaciones en cada una de 3 repeticiones | `python benchmarks/run_benchmark.py` |
| **Muse Spark en vivo (corrida inicial)** | **68/72** contratos (fácil `24/24`, moderado `24/24`, difícil `20/24`) | [36 prompts y cada resultado](benchmarks/RESULTS.md) |
| **Seguimiento tras hallazgos** | **6/6** ensayos focalizados (criterio de búsqueda vacía y esquema de presupuesto temporal) | [Fallos y correcciones](benchmarks/FINDINGS.md) |
| **Integridad de evidencia publicada** | **144** artefactos verificados por SHA-256 · `0` errores · **104** entradas de procedencia | `python benchmarks/verify_artifacts.py` · `python scripts/check_provenance.py` |
| **Dos campañas reales en VMAT2** | Ambas: 2 acopladas, 1 omitida; auditoría real, vídeo y ZIP completo | [Campaña 1](benchmarks/published/capsule/README.md) · [Campaña 2](benchmarks/published/capsule-reproduction/README.md) |
| **Prueba final de integración** | **16/16** aserciones sobre código corregido, límites temporales y cero escrituras antes de aprobar | [Entrega final e intento fallido conservado](benchmarks/published/release-check/README.md) |

**Límites honestos:** las pruebas guionizadas miden el comportamiento del arnés y las corridas en vivo miden esas tareas fijas. Las dos campañas VMAT2 repiten un mismo entorno y protocolo; no son replicaciones científicas independientes. MolChat nunca calcula afinidades por sí mismo: los scores y controles físicos provienen de MolDesign (AutoDock Vina + PoseBusters), y un score de Vina no demuestra actividad biológica ni potencia.

### Gráficas en vivo y captura de entregable

<p align="center">
  <img src="benchmarks/published/figures/live-by-difficulty.svg" alt="Resultados iniciales de Muse Spark por dificultad: fácil 24/24, moderado 24/24, difícil 20/24" width="435" />
  <img src="benchmarks/published/figures/live-latency.svg" alt="Tiempo total por prompt en vivo incluyendo modelo, herramientas y red" width="435" />
</p>

> La puntuación inicial de Muse Spark se conserva íntegra, incluidos los cuatro fallos que destaparon un defecto del evaluador y un campo faltante de tiempo límite (el seguimiento `6/6` se reporta por separado). Los tiempos reflejan latencia de modelo, herramientas y red, no velocidad de docking.

<p align="center">
  <img src="benchmarks/published/release-check/screenshots/03-stop.png" alt="Tabla real de MolChat: aspirina no calificó, ketanserina cumplió la regla, valbenazina no se evaluó" width="840" />
  <br />
  <sub><em>Captura real de la corrida de integración en VMAT2: ketanserina cumplió el umbral y los controles PoseBusters, por lo que valbenazina quedó marcada como <strong>no evaluada</strong>. <a href="benchmarks/published/release-check/README.md">Capturas completas de aprobación y cuaderno</a> · <a href="benchmarks/published/release-check/delivery.zip">ZIP de entrega original</a> · <a href="kit/vmat2-run/">ZIP de la corrida VMAT2</a></em></sub>
</p>

---

## Dictado de voz offline (TinyASR nativo)

MolChat ofrece dictado local en tiempo real sin que el audio salga del equipo (`src/molchat_agent/voice/tinyasr_native.py` + `normalizer.py`):

1. **Sin runtime externo:** carga la librería nativa (`libtinyasr.so`, `tinyasr.dll` o `libtinyasr.dylib`) directamente desde Python por `ctypes` en un hilo dedicado.
2. **Integridad antes de cargar:** rechaza cargar el binario si su SHA-256 no coincide con `<librería>.sha256` dentro de `MOLCHAT_TINYASR_DIR` (`~/.molchat/tinyasr` por defecto).
3. **Consentimiento impuesto por servidor:** permanece apagado hasta habilitarlo en Ajustes o en el menú del micrófono; si está desactivado, las rutas de voz responden `403` y revocar el permiso aborta cualquier transmisión activa.
4. **Degradación honesta:** en un clon limpio sin pesos de `tinyasr`, `/v1/capabilities` declara `stt: "none"` y las rutas de transcripción devuelven `501`, nunca redirigen a una API externa en silencio.

---

## Por dónde empezar

| Si quieres… | Ve a |
|---|---|
| Usar MolChat dentro de MolDesign en Windows o Linux con docking real y voz offline | [Repositorio de MolDesign](https://github.com/srcacahuate619/moldesign-app) · [Primeros pasos](kit/es/GETTING_STARTED.md) |
| Inspeccionar el flujo de una sola aprobación sin claves ni MolDesign | [Prueba sin claves del flujo aprobado](#prueba-sin-claves-del-flujo-aprobado) |
| Consultar el puente de anfitrión (`SSE` + `postMessage`) o extender herramientas | [Contrato de acciones de host](docs/HOST_CONTRACT.md) · [Extender MolChat](kit/es/EXTENDING.md) |
| Revisar el kit del hackathon de Meta, registros de Muse Spark y entrega congelada | [Kit en español](kit/es/README.md) · [El hackathon](kit/es/HACKATHON.md) · [Entrega congelada](kit/FINAL_RELEASE.md) |
| Abrir la interfaz de chat independiente en local | [Compilar y abrir la interfaz](#compilar-y-abrir-la-interfaz) |

## Prueba sin claves del flujo aprobado

Usa **Python 3.11 o 3.12** (cubiertos en la CI) desde un clon limpio:

```sh
git clone https://github.com/srcacahuate619/moldesign-molchat.git
cd moldesign-molchat
python -m venv .venv
# Activar: source .venv/bin/activate (Linux/macOS) o .\.venv\Scripts\Activate.ps1 (PowerShell)
python -m pip install -e ".[dev]"
python -c "from pathlib import Path; Path('reports').mkdir(exist_ok=True)"
python -m pytest -q --basetemp=reports/judge-demo tests/server/test_workflow_chat.py
```

Las pruebas ejercitan la API de chat alojada con un modelo guionizado y un anfitrión MolDesign simulado: rechazan huellas incorrectas, ejecutan aprobaciones válidas una sola vez, registran fallos de moléculas y detienen el ciclo antes del tercer candidato. Revisa `reports/judge-demo/**/salida/**/entrega.zip` (`cuaderno/cuaderno.md` y `MANIFEST.json`). Suite completa: `PYTHONPATH=src:. python -m pytest -q`.

La [imagen Docker independiente](benchmarks/README.md#optional-container) verifica la salud del sidecar y el benchmark sintético de 3 repeticiones bajo `--network none` y sin credenciales.

## Compilar y abrir la interfaz

Requiere **Node.js 22.12+** en el mismo entorno virtual (o `pip install -e ".[server]"`):

```sh
npm --prefix ui ci
npm --prefix ui run build
MOLCHAT_PROVIDER=fake python -m molchat_agent serve --ui-dist ui/dist
```

*(En PowerShell: `$env:MOLCHAT_PROVIDER = 'fake'; python -m molchat_agent serve --ui-dist ui/dist`.)*

Abre <http://127.0.0.1:8771>, pega el token impreso en consola y prueba **Listar receptores** en la pestaña Planes. Ver [Sidecar y API](docs/SIDECAR.md).

## Construir y verificar el paquete vendorizable

```sh
python -m pip install build
python -m build
python scripts/make_manifest.py --write
python scripts/make_manifest.py --check dist/molchat-vendorizable
```

---

## Frontera del proyecto y licencia

MolChat (`GPL-3.0-or-later`) se desarrolla y distribuye como programa independiente; [MolDesign](https://github.com/srcacahuate619/moldesign-app) lo empaqueta sin modificar por commit sellado en manifiesto y se comunica con él estrictamente por HTTP local y mensajes de iframe. El código reutilizado y las contribuciones fechadas constan en [PROVENANCE.md](PROVENANCE.md) y [kit/es/HACKATHON.md](kit/es/HACKATHON.md).

[Guía de versiones y compatibilidad](docs/RELEASES.md) · [Seguridad](docs/SEGURIDAD.md) · [Procedencia](PROVENANCE.md) · [Licencia (GPL-3.0-or-later)](LICENSE) · [Citación](CITATION.cff)
