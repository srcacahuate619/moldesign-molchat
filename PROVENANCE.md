# Procedencia — MolChat Agent

### tests/server/test_events_flush.py, tests/server/test_harness_modes_routing.py

- Origen: código nuevo de este repositorio.
- Commit de MolDesign: N/A.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: ninguno; pruebas de flush periódico SSE para WebKitGTK, limpieza de métricas de herramientas, modo Asistido, enrutamiento Evaluación vs Batch, filtro de receptores propios y avisos críticos proactivos.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_events_flush.py, tests/server/test_harness_modes_routing.py.

### src/molchat_agent/server/settings_store.py, tests/voice/test_voice_settings.py

- Origen: código nuevo de este repositorio.
- Commit de MolDesign: N/A.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: ninguno; se añade el ajuste de dictado (activado o desactivado) que el servidor guarda en disco y hace cumplir.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_voice_settings.py.

### src/molchat_agent/voice/tinyasr_native.py, scripts/build_tinyasr_dll.py, tests/voice/test_tinyasr_native.py

- Origen: código nuevo de este repositorio. La biblioteca que carga no viaja en él: se compila desde la API en C de dkaraush/tinyasr (Apache-2.0), con el commit fijado dentro de scripts/build_tinyasr_dll.py.
- Commit de MolDesign: N/A.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: envoltorio ctypes y script de compilación. Del proyecto original sólo se cambia una línea del clon (el tipo de crate pasa a incluir `cdylib`); el código fuente no se modifica. El script deja la licencia Apache-2.0 de tinyasr junto a la biblioteca, que se distribuye por separado.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_tinyasr_native.py (con la biblioteca real sólo si está instalada).

### src/molchat_agent/voice/normalizer.py, src/molchat_agent/voice/tinyasr.py, src/molchat_agent/voice/postprocess.py, tests/voice/test_normalizer.py, tests/voice/test_tinyasr.py, tests/voice/test_postprocess.py

- Origen: código nuevo de este repositorio para transcripción local offline con TinyASR y normalización fonética/IUPAC química v2.1.
- Commit de MolDesign: N/A.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: nuevo subsistema de voz offline (`SpeechToText` + normalizador determinista + posproceso offline); los pesos del modelo TinyASR no se incluyen en el repositorio.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_normalizer.py, tests/voice/test_tinyasr.py, tests/voice/test_postprocess.py.

### src/molchat_agent/conversation/tool_loop.py, src/molchat_agent/conversation/harness_tools.py, tests/conversation/test_tool_loop.py, tests/conversation/test_harness_tools.py, tests/server/test_harness_chat.py

- Origen: código propio experimental de MolChat, commit 94605d715877f9de04814b42392772e2ec96297c, con ejecutores nuevos.
- Commit de MolDesign: N/A.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: ciclo estructurado y herramientas del agente; la consulta pública vive en MolChat y la operación de casos se delega al host.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_tool_loop.py, tests/conversation/test_harness_tools.py.

### src/molchat_agent/conversation/pubchem.py, tests/conversation/test_pubchem_owned.py

- Origen: código propio previamente desarrollado en MolDesign para la consulta informativa, trasladado al lado MolChat.
- Commit de MolDesign: N/A; la versión de origen estaba sin registrar en la copia local.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: consulta HTTPS en MolChat; autorización asíncrona por cuenta antes de cada petición.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_pubchem_owned.py.

### src/molchat_agent/conversation/case_selection.py, tests/conversation/test_case_selection.py, tests/server/test_case_host_action.py

- Origen: código nuevo de este repositorio para una solicitud de creación de caso al host.
- Commit de MolDesign: N/A; integración mediante mensajes y resultado confirmado.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: selección validada, respuesta del host por cuenta y pruebas de rechazo.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_case_selection.py y tests/server/test_case_host_action.py.

Ledger de porte desde MolDesign (PLAN §21). Ningún fichero entra desde
MolDesign sin una entrada aquí. Formato obligatorio por pieza portada: origen
exacto, commit fijado, autoría, transformación, licencia resultante y tests.

Commit de referencia de MolDesign fijado en la Fase 0:
`66ff524334267c56558b7a3cce94cb919edbad2e`, rama `codex/release-hygiene`,
verificado el 2026-10-26 en el árbol local de MolDesign (solo lectura).
Asunto del commit: `FEP-06-HUM: contacto para inscribirse y entregar`.
El árbol de MolDesign tenía cambios sin commitear al fijarlo (2 modificados,
1 sin seguimiento); la referencia es el commit, no el árbol de trabajo.

Nota de higiene: los orígenes futuros se escriben en forma repo-relativa
(`backend/services/ai/...` más el commit), sin letra de unidad, para que este
fichero —que sí se publica— nunca contenga rutas de máquina. La única
excepción tolerada por `scripts/check_secrets.py` son líneas `- Origen:` que
citen una ruta exacta exigida por una auditoría.

Titularidad: Johan Amezcua es el único titular del código de MolDesign
(historial de un solo autor, `CONTRIBUTORS.md` con el conjunto pre-CLA vacío),
por lo que puede relicenciar su código bajo GPL-3.0-or-later. Cada entrada de
porte futuro lo dejará constado.

Esto es ingeniería de procedencia, no asesoría jurídica.

## Entradas retroactivas del kit inicial (Fase 0)

Todo el kit inicial es **código nuevo**, sin porte desde MolDesign: ningún
módulo se copió de `backend/services/ai/`, de Molcy ni de ningún otro proyecto.
La auditoría de extracción (`docs/AUDITORIA.md`) documenta que la relación con
MolDesign es por API HTTP, no por copia de código.

### LICENSE

- Origen: texto estándar copiado sin cambios del `LICENSE` publicado en
  `https://github.com/srcacahuate619/moldesign-molcy` (verificado byte a byte,
  SHA-256 `8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903`)
- Commit de MolDesign: N/A (no procede de MolDesign)
- Autoría: Free Software Foundation (texto de la licencia); la decisión de
  aplicarla a este repo es de Johan Amezcua
- Transformación: ninguna (copia literal del texto estándar)
- Licencia resultante: GPL-3.0-or-later
- Tests: `scripts/check_provenance.py` (existencia y coherencia del ledger)

### src/molchat_agent/__init__.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (versión `0.1.0` del paquete)
- Licencia resultante: GPL-3.0-or-later
- Tests: suite general (`python -m pytest -q`)

### src/molchat_agent/bridge.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign;
  `docs/AUDITORIA.md` lo distingue del runtime de MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (cliente HTTP con guarda loopback/HTTPS)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_bridge.py

### src/molchat_agent/capabilities.py

- Origen: código nuevo en este repositorio (contrato inspirado en
  `backend/services/ai/tool_registry.py`, sin copiarlo)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (allowlist de 6 herramientas HTTP)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_capabilities.py

### src/molchat_agent/cli.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (CLI `plan → inspect → execute`)
- Licencia resultante: GPL-3.0-or-later
- Tests: ejecución manual de la CLI; cobertura vía tests de plan/executor

### src/molchat_agent/executor.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign;
  el servidor sigue siendo dueño de las propuestas, `propuestas_de_docking.py`
  se conserva en MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (aprobación por hash, freno por preflight)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_executor.py

### src/molchat_agent/meta.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (planificador Muse Spark, solo lectura)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_meta.py

### src/molchat_agent/plan.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (plan inmutable esquema /1, digest SHA-256)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_executor.py (huella y aprobación)

### tests/test_bridge.py, tests/test_capabilities.py, tests/test_executor.py, tests/test_meta.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (29 tests, dobles HTTP, sin integración real)
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests (`python -m pytest -q`)

### docs/AUDITORIA.md, docs/HOJA_DE_RUTA.md, README.md, pyproject.toml, NOTICE.md, .gitignore

- Origen: documentos y metadatos nuevos de este repositorio (sin porte)
- Commit de MolDesign: N/A (las referencias a MolDesign son por URL pública
  y rutas de solo lectura, no copias de código)
- Autoría: Johan Amezcua
- Transformación: documentos nuevos; en Fase 0 la licencia declarada cambia
  de `GPL-3.0-only` a `GPL-3.0-or-later`
- Licencia resultante: GPL-3.0-or-later
- Tests: `scripts/check_provenance.py`, `scripts/check_secrets.py`

### tests/test_check_scripts.py

- Origen: código nuevo en este repositorio (pruebas de los checkers de la
  Fase 0, añadidas por el supervisor en la revisión de cierre de la fase)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (las sondas negativas de supervisión como
  tests permanentes de `scripts/check_secrets.py` y `check_provenance.py`)
- Licencia resultante: GPL-3.0-or-later
- Tests: es el test (`python -m pytest tests/test_check_scripts.py`)

### scripts/check_provenance.py, scripts/check_secrets.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (puertas de salida de la Fase 0)
- Licencia resultante: GPL-3.0-or-later
- Tests: se verifican a sí mismos en verde sobre el árbol actual
  (`python scripts/check_provenance.py`, `python scripts/check_secrets.py`)

## Entradas de la Fase 1 (fundación verificada e híbrido real)

### src/molchat_agent/config.py, tests/test_config.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 1.6: configuración centralizada por
  entorno; sustituye el acceso disperso a `os.getenv` en `bridge.py` y `meta.py`)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_config.py

### src/molchat_agent/providers/base.py, src/molchat_agent/providers/fake.py, src/molchat_agent/providers/__init__.py, tests/providers/test_port.py

- Origen: código nuevo en este repositorio; diseño del puerto inspirado en
  `backend/services/ai/providers/base.py` (commit de referencia) sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tareas 1.2/1.3 parciales: puerto
  `LLMProvider`, estados de salud con `no_consent`, catálogo de solo lectura,
  proveedor determinista `fake`); sin acoplamiento a cuentas ni a MolDesign
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_port.py

### src/molchat_agent/providers/registry.py, tests/providers/test_registry.py

- Origen: código nuevo en este repositorio; diseño del registro inspirado en
  `backend/services/ai/providers/registry.py` (commit de referencia) sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 1.2: registro con perfiles
  `hackathon`/`default`; sin persistencia por usuario, que vive en
  `config.py` y en el almacén de consentimientos)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_registry.py

### src/molchat_agent/providers/meta.py, src/molchat_agent/meta.py, tests/providers/test_meta_policy.py

- Origen: `src/molchat_agent/meta.py` de este repositorio (código nuevo del kit
  inicial, sin porte desde MolDesign); movido a `providers/meta.py`
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: movido al puerto `LLMProvider` (tareas 1.2/1.8) con
  `reasoning_effort` configurable (default `medium`), modelo Standard fijado y
  veto al nivel `contributor`; `meta.py` queda como shim una versión
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_meta.py (vía shim), tests/providers/test_meta_policy.py

### src/molchat_agent/providers/openai_compatible.py, tests/providers/test_openai_compatible.py

- Origen: código nuevo en este repositorio; diseño inspirado en
  `backend/services/ai/providers/openai_provider.py` (commit de referencia)
  sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 1.3): sin defaults de terceros,
  remoto exige HTTPS, localidad calculada desde la URL; `meta.py` reutiliza
  el nuevo `readonly_plan_schema` de `base.py`
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_openai_compatible.py

### src/molchat_agent/providers/local_http.py, tests/providers/test_local_http.py

- Origen: código nuevo en este repositorio; diseño inspirado en
  `backend/services/ai/local_llm.py` y
  `backend/services/ai/providers/local_llm_provider.py` (commit de referencia)
  sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 1.3): proveedores `llama-server`
  (sobre `/v1`) y `ollama` (API nativa `/api/chat` + `/api/tags` con
  validación de modelo instalado) loopback-only; sin gestión del proceso
  servidor (Fase 5)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_local_http.py, tests/providers/test_ollama.py,
  tests/providers/test_parity.py

### tests/providers/test_ollama.py, tests/providers/test_parity.py

- Origen: código nuevo en este repositorio; diseño de Ollama inspirado en
  `backend/services/ai/providers/ollama_provider.py` (commit de referencia)
  sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 1.3): tests del proveedor `ollama` y
  prueba de paridad fake/local/Meta sobre el mismo objetivo
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests

### tests/providers/test_consent.py

- Origen: código nuevo en este repositorio; diseño del gate inspirado en
  `backend/services/ai/consent.py` (commit de referencia) sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 1.4): destino `proveedor@host`
  calculado, desconocido→remoto, revocación por proveedor, offline manda,
  `status()` sin sondear sin consentimiento; el CLI `plan` rutea por registro
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_consent.py

### tests/test_doctor.py

- Origen: código nuevo en este repositorio; espíritu de
  `backend/services/ai/startup_detection.py` (commit de referencia)
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 1.5): `molchat-agent doctor` con
  `--consents`, `--grant-consent` y `--revoke`; transportes httpx perezosos y
  sondeos concurrentes
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_doctor.py

### tests/contract/test_live_moldesign.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 1.1): suite de contrato en vivo, 10
  peticiones sobre las 6 capacidades, `@pytest.mark.contract`, excluida por
  defecto vía `addopts`; salta sin fallar sin backend/token
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests (manuales, pre-release)

### docs/ARQUITECTURA.md, docs/CONTRATO_MOLDESIGN.md

- Origen: documentos nuevos de este repositorio (sin porte)
- Commit de MolDesign: N/A (las referencias internas son por ruta de solo
  lectura con el commit fijado, no copias)
- Autoría: Johan Amezcua
- Transformación: documentos nuevos (tarea 1.7): arquitectura del puerto de
  proveedores y contrato `moldesign.molchat/1` con guía de la suite en vivo
- Licencia resultante: GPL-3.0-or-later
- Tests: N/A (documentación; la suite que describen es tests/contract/)

## Entradas de la Fase 2 (conversación determinista)

### scripts/record_fixtures.py, tests/quality/fixtures/properties.json

- Origen: código nuevo; valores computados con `services/ai/tools/rdkit_tools.py`
  (commit de referencia), no copiados de memoria
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 2.7, base): grabador reproducible
  (backend por argv, sin rutas de máquina) + 8 moléculas con descriptores RDKit
  reales y veredictos Lipinski/Veber/PAINS
- Licencia resultante: GPL-3.0-or-later
- Tests: validación de parseo en la propia grabación (falla si falta un campo)

### src/molchat_agent/conversation/intents.py, src/molchat_agent/conversation/__init__.py, tests/conversation/test_intents.py

- Origen: código nuevo en este repositorio; reglas reimplementadas desde
  `backend/services/ai/intent_classifier.py` (commit de referencia) sin copiar
  código; tabla mínima de 8 moléculas verificada contra `known_molecules.py`
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 2.2) con 3 fixes documentados vs el
  original (suggest no roba "dame las propiedades de X", "qué son" es
  conceptual, "y la X?" es anáfora); validación SMILES estructural sin RDKit
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_intents.py (consultas quality + regresiones)

### src/molchat_agent/conversation/deterministic.py, tests/conversation/test_deterministic.py

- Origen: código nuevo en este repositorio; semántica reimplementada desde
  `backend/services/ai/deterministic_responder.py` (commit de referencia) sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 2.3): ranking, comparación,
  propiedades, historial de sesión y drug-likeness con entradas tipadas en
  vez de parsear texto de tools; fixes vs original ("mejor/peor afinidad"
  por calidad, default MW solo con comparativos); tests de inversión
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_deterministic.py

### src/molchat_agent/conversation/evidence.py, src/molchat_agent/conversation/prompts.py, tests/conversation/test_evidence.py

- Origen: código nuevo en este repositorio; diseño reimplementado desde
  `backend/services/ai/tool_registry.py` (clases epistémicas, `FIN_DE_EVIDENCIA`)
  y la verificación numérica del guard (commit de referencia), sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 2.4): bloques de evidencia con clase y
  fuente, abstención sin números, verificación numérica contra valores
  verificados, prompts versionados sin datos de usuario
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_evidence.py

### src/molchat_agent/conversation/memory.py, tests/conversation/test_memory.py

- Origen: código nuevo en este repositorio; diseño reimplementado desde
  `backend/services/ai/memory_store.py` y `conversation_state.py` (commit de
  referencia) sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: reimplementado (tarea 2.5): conversaciones + moléculas de
  sesión por propietario, fallos de persistencia ruidosos, búsqueda LIKE por
  dueño, compresión determinista; sin embeddings ni FTS (cuando una tool los pida)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_memory.py (incluye aislamiento Alice/Mallory)

### tests/providers/test_chat.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 2.6, base): `chat()` no-streaming en
  los 5 proveedores para el camino conceptual verificado; `fake` responde
  texto canned sin dígitos
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_chat.py

### src/molchat_agent/conversation/engine.py, src/molchat_agent/conversation/tools.py, tests/conversation/test_engine.py, tests/conversation/test_engine_llm.py

- Origen: código nuevo en este repositorio; flujo reimplementado desde el
  patrón v3 de `docs/34_MOLCHAT_V3.md` y la descomposición de `chat_service.py`
  (commit de referencia), sin copiar el monolito
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 2.6): turno clasifica→herramienta→
  determinista | LLM verificado, con backend tipado, evidencia por turno,
  consentimiento antes de chat remoto, abstención sin números y streaming
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_engine.py, tests/conversation/test_engine_llm.py

### tests/quality/runner.py, tests/quality/test_quality.py, tests/quality/cases.json, tests/quality/__init__.py

- Origen: consultas verbatim de `backend/quality_suite.py` (commit de
  referencia); runner y validadores reimplementados, no copiados
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: portados (tarea 2.7): 43 casos a JSON + runner con
  validadores sobre fixtures tipados (coherencia por construcción);
  pata local vía `MOLCHAT_QUALITY_PROVIDER`; gate de latencia 300 ms
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests (43/43 con `fake` al cierre)

### tests/adversarial/test_gate.py, tests/adversarial/__init__.py

- Origen: casos adaptados de `backend/tests/test_gate_molchat_adversarial.py`
  (commit de referencia); tests reescritos contra el motor nuevo
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: portados (tarea 2.7): 16 pruebas en 4 frentes (inyección,
  fuga, tool-calls inválidos, alucinación); config por-cuenta no aplica
  (sidecar monousuario) y se documenta en `docs/PARIDAD.md`
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests

### scripts/ab_reasoning.py, docs/PARIDAD.md, docs/SEGURIDAD.md

- Origen: código y documentos nuevos (sin porte); matriz levantada sobre
  `backend/services/ai/tools/*.py` y `docs/34_MOLCHAT_V3.md`, `docs/67_GATE_MOLCHAT.md`
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: nuevo (tareas 2.1/2.8/2.9): matriz de paridad viva con
  veredictos de inventario, modelo de amenazas, corredor A/B por el gate
  de consentimiento (ejecución pendiente de clave Meta)
- Licencia resultante: GPL-3.0-or-later
- Tests: N/A (docs + script manual; el A/B exige API real)

### tests/conversation/test_engine_failures.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (corrección F2-C1 del supervisor): regresión
  de los 4 `_abstain` doblemente envueltos en `engine.py`; cada camino de
  fallo devuelve `str`; voseo a neutro (F2-C2); robustez ante proveedor
  deshabilitado en el camino conceptual
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests

### tests/quality/small_model_goals.json, scripts/measure_small_models.py, docs/MEDICION_MODELOS_PEQUENOS.md

- Origen: código y documentos nuevos (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (corrección F2-C5 del supervisor): medición
  formal de modelos pequeños (métrica "válido y sin inventados y sin pasos
  extra", 4 objetivos, corredor reproducible, resultados Qwen 0/4 y Bonsai
  0/4 con llama-server CUDA local)
- Licencia resultante: GPL-3.0-or-later
- Tests: N/A (medición manual con servidor local; ver documento)

### docs/AB_REASONING.md, docs/ab_reasoning_20261026.json

- Origen: medición nueva con Muse Spark 1.3 Standard (clave temporal del
  propietario, solo para este experimento; ningún dato privado enviado)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: informe (tarea 2.9): A/B medium/high/xhigh sobre 30 metas,
  90/90 válidos, latencia monótona; default `medium` se mantiene con evidencia
- Licencia resultante: GPL-3.0-or-later
- Tests: N/A (informe de medición; corredor en scripts/ab_reasoning.py)

### src/molchat_agent/providers/registry.py, src/molchat_agent/plan.py, src/molchat_agent/providers/base.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: correcciones Enmienda 2026-10-26-B del supervisor:
  F2-C6 consentimiento de contenido (`huella+history`, chat remoto sin
  historial hasta otorgarlo), F2-C7 copia profunda en Plan (cierra la
  ventana de mutación durante `await`), F2-C8 `plan_from_content` valida
  contra el catálogo exacto enviado al proveedor
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_consent.py, tests/test_executor.py,
  tests/providers/test_port.py (+ engine/doctor/chat)

## Entradas de la Fase 3 (orquestación real)

### src/molchat_agent/tools/catalog.py, src/molchat_agent/tools/moldesign.py, src/molchat_agent/tools/__init__.py, src/molchat_agent/capabilities.py, tests/tools/__init__.py, tests/tools/test_catalog.py, tests/tools/test_moldesign.py

- Origen: código nuevo en este repositorio; endpoints verificados uno por uno
  en `backend/api/routers/` (commit de referencia), sin copiar código
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 3.1): registro de capacidades con
  riesgo/clase epistémica/procedencia/salidas, 23 capacidades MolDesign
  verificadas, puente con query/body/bytes/SSE; `capabilities.py` queda
  como shim; `create_docking_proposal` y `start_batch` excluidos con motivo
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/tools/test_catalog.py, tests/tools/test_moldesign.py,
  tests/test_bridge.py (bytes/SSE/query-POST)

### tests/test_plan.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 3.2): esquema /2 con bindings
  `{"$from": "sN.ruta"}` (forma, orden, cabeza declarada), resolución
  tipada en runtime, digest sobre la forma sin resolver, /1 intacto
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_plan.py

### src/molchat_agent/orchestration/store.py, src/molchat_agent/orchestration/budget.py, src/molchat_agent/orchestration/__init__.py, tests/orchestration/__init__.py, tests/orchestration/test_store.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tareas 3.3/3.5): estados persistentes con
  transiciones auditadas, outcomes y jobs reanudables, presupuestos que
  bloquean con motivo en vez de excepciones crudas
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/orchestration/test_store.py

### src/molchat_agent/orchestration/jobs.py, tests/orchestration/test_jobs.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 3.4): seguimiento de evaluaciones
  (SUCCESS/FAILURE) y lotes (completed/cancelled) con backoff 2s→30s,
  una ventana SSE como espera (polling como veredicto), cancelación
  explícita y reanudación sobre la misma fila
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/orchestration/test_jobs.py

### src/molchat_agent/executor.py, tests/test_executor.py

- Origen: evolución de `executor.py` del kit inicial (código nuevo Fase 0)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tareas 3.2–3.5): resolución de bindings
  con tipado en runtime, seguimiento de jobs en pasos write, store/budget
  por inyección, bytes en reportes, `resume()` sin re-ejecución; sin
  store/jobs el comportamiento previo se conserva intacto
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_executor.py

### tests/contract/conftest.py, tests/contract/test_live_fase3.py, scripts/demo_fase3.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tareas 3.6/3.7 base): fixture de contrato
  compartida con sonda autenticada, 17 casos Fase 3 (errores seguros +
  positivos con id), script de demo operada A/B/C/D con SKIPs honestos
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests (manuales con backend real)

### src/molchat_agent/bridge.py, src/molchat_agent/orchestration/store.py, docs/CONTRATO_MOLDESIGN.md

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tareas 3.8/3.9, MP-04/MP-05 adoptados):
  `BridgeTransportError` distinto de error-respuesta, cabecera
  `X-Idempotency-Key`, tabla de claves con claim atómico, estado
  `ambiguous` sin reenvío, reporte con decisión humana enlazada,
  CR-06/CR-07 registradas
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_executor.py, tests/test_bridge.py,
  tests/orchestration/test_store.py

### src/molchat_agent/server/auth.py, src/molchat_agent/server/__init__.py, tests/server/__init__.py, tests/server/test_auth.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 4.1, MP-06): sesiones de host firmadas
  HMAC con permisos, audiencia y caducidad verificables; sin secreto no se
  acuña ni se verifica nada
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_auth.py

### src/molchat_agent/server/app.py, src/molchat_agent/server/events.py, src/molchat_agent/server/state.py, tests/server/test_app.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 4.1): API del sidecar (salud, catálogo,
  conversaciones, chat SSE) con guard ASGI de Host/Origen, sesiones por
  llamada y proceso monousuario ligado a la cuenta
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_app.py

### src/molchat_agent/server/executions.py, tests/server/test_executions.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 4.1): propuesta de planes por proveedor
  y ejecuciones en segundo plano con snapshots SSE; la cancelación cancela
  los trabajos remotos y marca `cancelling` hasta que el runner aterriza
  `cancelled` con su reporte final
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_executions.py

### src/molchat_agent/voice/stt.py, src/molchat_agent/voice/moldesign_whisper.py, src/molchat_agent/voice/__init__.py, tests/voice/__init__.py, tests/voice/test_whisper.py, tests/server/test_transcribe.py

- Origen: `transcribe_local` migrado desde `bridge.py` (código nuevo Fase 0);
  puerto y endpoint nuevos en este repositorio
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 4.3): puerto `SpeechToText`, backend
  Whisper local de MolDesign, `POST /v1/transcribe` con permiso `transcribe`
  y topes; devuelve texto para confirmar, nunca ejecuta
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_whisper.py, tests/server/test_transcribe.py

### src/molchat_agent/voice/local_whisper.py, tests/voice/test_local_whisper.py

- Origen: código nuevo en este repositorio (completado por el supervisor al
  cerrar la Fase 4: la instancia de revisión respondía 501 sin
  faster-whisper en la plataforma)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo: STT local con faster-whisper (puerto
  `SpeechToText`, §12 «STT propio opcional») y `ChainSTT` — plataforma
  primero, local de respaldo; `serve` lo cablea tras el backend de MolDesign
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_local_whisper.py

### src/molchat_agent/server/serve.py, tests/server/test_serve.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 4.4): cableado standalone
  (config→registry→memoria→bridge→ejecuciones→STT), bind solo-loopback
  verificado, token standalone acuñado una vez, UI estática servida con
  anti-traversal; `molchat-agent serve`
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_serve.py

### scripts/check_ui_build.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 4.5): puerta de demo que rehúsa un
  `ui/dist` ausente o más viejo que sus fuentes, con rebuild indicado
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_check_scripts.py

### src/molchat_agent/tools/moldesign.py, src/molchat_agent/bridge.py, src/molchat_agent/executor.py, src/molchat_agent/orchestration/store.py, tests/contract/test_live_cr.py

- Origen: código nuevo en este repositorio; endpoints verificados en la rama
  feat/molchat-plataforma-cr del repo de MolDesign (CR-06/CR-07), sin copiar código
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (Fase 5, adopción CR): capacidades
  `create_docking_proposal` (write, 409-bloqueantes→blocked) y
  `reconcile_operation`; cabecera verificada `Idempotency-Key`;
  `BridgeError` con status/detail; reconciliación al perder respuesta
  (COMPLETADA adopta, FALLIDA/PENDIENTE mantienen ambiguous) y `resume()`
  que reabre `ambiguous` vía `store.reopen()` solo al adoptar
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_executor.py, tests/test_bridge.py, tests/tools/,
  tests/orchestration/test_store.py, tests/contract/test_live_cr.py (vivo)

### src/molchat_agent/runtime/llama_server.py, src/molchat_agent/runtime/models.py, src/molchat_agent/runtime/__init__.py, tests/runtime/__init__.py, tests/runtime/test_llama_server.py, tests/runtime/test_models.py, tests/runtime/test_cli.py

- Origen: backend/services/ai/local_llm.py (brújula: cwd en el binario,
  creationflags literales, drenaje de stdout, probe sync, atexit) y
  backend/services/ai/model_registry.py (idea de catálogo); reimplementado
  sin ResourceManager, core.config/hardware ni structlog
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 5.4): ciclo de vida start/stop/health
  idempotente con GPU auto simplificada, argv builder inyectable, catálogo
  .gguf agnóstico de máquina y descarga https con tope y SHA-256
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/runtime/test_llama_server.py (subproceso stub real),
  tests/runtime/test_models.py

### src/molchat_agent/tools/molcy.py, tests/tools/test_molcy.py, tests/contract/test_live_molcy.py

- Origen: código nuevo en este repositorio; endpoints verificados en
  backend/api/routers/molcy.py de la rama feat/molchat-plataforma-cr
  (fuentes, trabajos, estado, procedencia, cancelar), sin copiar código
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 5.1): tool-pack Molcy (descubrir,
  pedir render GPU, seguir trabajo, leer acta, cancelar); JobTracker y
  ejecutor siguen renders (en_cola/renderizando→completo/fallido/
  cancelado); el MP4 nunca pasa por el agente (deep link open_molcy)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/tools/test_molcy.py, tests/orchestration/test_jobs.py,
  tests/test_executor.py, tests/contract/test_live_molcy.py (vivo)

### src/molchat_agent/providers/claude.py, src/molchat_agent/providers/gemini.py, tests/providers/test_claude.py, tests/providers/test_gemini.py

- Origen: backend/services/ai/providers/claude_provider.py y
  gemini_provider.py (brújula: modelos y salud por defecto, mapeo de roles
  Gemini, auth por cabecera); reimplementados sobre httpx sin el SDK de
  Anthropic ni acoplamientos, en la forma de la casa (plan/chat/salud)
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 5.3): proveedores remotos solo-perfil
  default (hackathon los deshabilita, §6.1.1); plan pide JSON
  (responseMimeType en Gemini); sin claves en vivo aún, probados con mocks
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_claude.py, tests/providers/test_gemini.py,
  tests/providers/test_registry.py

### src/molchat_agent/voice/cloud_stt.py, tests/voice/test_cloud_stt.py

- Origen: código nuevo en este repositorio (sin porte: la plataforma no
  tiene STT en nube; contrato público OpenAI-compatible /audio/transcriptions)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 5.3): cliente multipart https con
  tope y forma verificada; opt-in triple (flag + URL/clave + permiso
  transcribe), exclusivo cuando activo (nunca fallback silencioso);
  `STTError` unifica errores de voz; `/v1/version` declara stt local/cloud/none
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_cloud_stt.py, tests/server/test_serve.py,
  tests/server/test_transcribe.py, ui/src/components/Settings.test.tsx

### src/molchat_agent/voice/vocabulary.py, src/molchat_agent/voice/evaluate.py, tests/voice/test_vocabulary.py, scripts/eval_stt.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 5.5): lexicón químico es/en con
  initial_prompt para faster-whisper local (el endpoint de plataforma no
  admite prompt: sin sesgo, declarado); puntuación pura de recall de
  términos; script operador con SKIP honesto sin audios
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/voice/test_vocabulary.py, tests/voice/test_local_whisper.py

### src/molchat_agent/orchestration/hypothesis.py, tests/orchestration/test_hypothesis.py, scripts/demo_fase5.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 5.2): ciclo acotado (cribado con
  planes auditados, ranking determinista documentado, plan create→approve
  con bindings, aprobación exacta por huella, comparación codificada,
  síntesis opcional, expediente propio declarado no-caso); demo operada
  de 2 rondas + vídeo Molcy del mejor con acta
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/orchestration/test_hypothesis.py; demo viva con backend CR

### scripts/make_manifest.py, packaging/molchat-manifest.schema.json, src/molchat_agent/__main__.py, tests/test_make_manifest.py, tests/test_main_entry.py, scripts/check_secrets.py, tests/test_check_scripts.py

- Origen: scripts/stage_molcy_motor.py, tools/molcy/molcy-manifest.json y
  backend/services/molcy/motor.py (brújula: blobs desde commit, árbol limpio,
  manifiesto exacto con sha256_conjunto, hash de licencia, scan de rutas,
  bytecode ignorado); detectores reutilizados de scripts/check_secrets.py
- Commit de MolDesign: 66ff524334267c56558b7a3cce94cb919edbad2e
- Autoría: Johan Amezcua (único titular; puede relicenciar bajo GPL-3.0-or-later)
- Transformación: código nuevo (tarea 6.1): genera la copia vendorizable
  (paquete + build UI + LICENSE/NOTICE/pyproject) con manifiesto
  moldesign.molchat/1; la UI viaja desde disco solo si el build está fresco
  y sus fuentes commiteadas; versión única pyproject/__init__; --check
  verifica conjunto exacto, hashes, licencia, secretos y forma del esquema.
  Caza del primer --write real: la rama UNC del detector chocaba con los
  escapes unicode del bundle React; se endureció (excluye backslash-u+hex
  y exige servidor alfanumérico) con regresión
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_make_manifest.py (repos git scaffold + forma),
  tests/test_main_entry.py, tests/test_check_scripts.py

### conformance/__init__.py, conformance/runner.py, conformance/cases/moldesign.json, conformance/cases/molcy.json, tests/test_conformance.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (tarea 6.2): kit de conformidad §6.4 con
  casos por pack; patas offline (integridad, validación, lecturas sin
  efecto ni clave, gate awaiting_approval, errores como abstención) y
  vivas (1b superficie vía OpenAPI con expansión de enums y
  pending_surface auditable, 3b oráculo de estado, 5b bogus); --register
  para packs de terceros. Cobertura de procedencia extendida a
  conformance/ (sin porte)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_conformance.py (offline completo, mock-live,
  pack extranjero, skips honestos), tests/test_check_scripts.py

### src/molchat_agent/tools/moldesign.py, tests/tools/test_moldesign.py, tests/tools/test_catalog.py, docs/CONTRATO_MOLDESIGN.md

- Origen: corrección sobre código propio; verdad verificada en
  backend/api/routers/evaluation.py (monta dossier bajo /evaluation) y en
  el OpenAPI vivo de una instancia de escritorio
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: fix cazado por el check 1b antes de existir el kit:
  get_case_dossier declaraba POST /dossier/... pero la plataforma sirve
  POST /evaluation/dossier/... (el prefijo del router se monta dentro de
  /evaluation); el positivo de contrato toleraba 404 y lo enmascaraba.
  Corregida ruta + provenance + doc; titular de conteo 30→31 (la tabla
  ya listaba 31 con la fila triple de rescoring)
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/tools/, tests/test_conformance.py, 1b en vivo

### src/molchat_agent/bridge.py, src/molchat_agent/server/executions.py, src/molchat_agent/server/state.py, src/molchat_agent/server/serve.py, src/molchat_agent/server/app.py, tests/server/test_hosted_forwarding.py

- Origen: código nuevo en este repositorio (sin porte desde MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo (Fase 6, soporte al host): en modo host
  (MOLCHAT_HOST_SECRET) el sidecar reenvía el Bearer de cada petición a
  la plataforma en vez del token fijo (with_token comparte cliente;
  submit/cancel atan la identidad; transcribe prueba plataforma-con-
  Bearer y cae a la cadena local); standalone intacto
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_hosted_forwarding.py, tests/test_bridge.py

### src/molchat_agent/tools/reference.py, examples/reference_backend/server.py, tests/test_reference_backend.py

- Origen: código nuevo en este repositorio; ejemplo sintético independiente
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: catálogo de ejemplo y prueba de conformidad HTTP local
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_reference_backend.py

### src/molchat_agent/providers/base.py, tests/providers/test_port.py, conformance/runner.py, scripts/check_provenance.py

- Origen: cambios sobre código de este repositorio
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: comprobación conservadora de identificadores explícitos;
  lectura fallida en vivo no cuenta como ausencia de mutación; cobertura del
  ledger ampliada a ejemplos Python
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_port.py, tests/test_reference_backend.py, tests/test_check_scripts.py

### src/molchat_agent/providers/openai_compatible.py, src/molchat_agent/providers/registry.py, src/molchat_agent/config.py, tests/providers/test_openai_compatible.py, tests/providers/test_registry.py

- Origen: cambios sobre código de este repositorio; configuración JSON consultada en la documentación pública de NVIDIA NIM
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: corrección de errores HTTP y opciones explícitas para modo JSON y razonamiento; se conserva la validación local
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_openai_compatible.py, tests/providers/test_registry.py; pruebas de NVIDIA documentadas en docs/EVALUACION_NVIDIA.md

### tests/conversation/test_platform_backend.py

- Origen: código nuevo de integración para el contrato HTTP de MolDesign
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código
- Transformación: pruebas de versión, identidad, capacidades y abstención del cliente
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_platform_backend.py y pruebas de contrato en vivo

### ui/src/components/Icons.tsx

- Origen: iconos vectoriales nuevos para la interfaz de este repositorio
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código
- Transformación: símbolos de interfaz locales, sin recursos remotos
- Licencia resultante: GPL-3.0-or-later
- Tests: pruebas de componentes de ui/src/components

### src/molchat_agent/providers/catalogo.py, tests/providers/test_catalogo.py

- Origen: código nuevo en este repositorio; el catálogo vive en la llave (`providers/catalogo.json`) y MolDesign lo lee de la copia verificada
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo: entrada inmutable por proveedor, carga y búsqueda por id; la URL y el host salen del catálogo, no del entorno
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_catalogo.py

### src/molchat_agent/providers/alojado.py, tests/providers/test_alojado.py

- Origen: código nuevo en este repositorio; sigue el contrato HTTP del modo alojado de MolDesign (`/molchat-host/`), sin copiar código de MolDesign
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: código nuevo: la clave de la cuenta llega para una sola llamada y el registro base nunca la guarda
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_alojado.py

### tests/providers/test_construir.py

- Origen: código nuevo en este repositorio (pruebas de la fábrica `construir` de `providers/registry.py`)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: pruebas nuevas: cada proveedor recibe su clave y su URL, y ninguna clave llega a otro proveedor
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests

### tests/test_bridge_proveedores.py

- Origen: código nuevo en este repositorio (pruebas del puente de proveedores con MolDesign)
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua
- Transformación: pruebas nuevas de la credencial con la sesión, de los motivos de rechazo sin claves y del error de transporte
- Licencia resultante: GPL-3.0-or-later
- Tests: son los tests

### src/molchat_agent/conversation/structure_check.py, tests/conversation/test_structure_check.py

- Origen: código nuevo en MolChat para comparar un molfile del editor con una referencia SMILES de PubChem usando RDKit.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: comparación de estructura y estereoquímica representada sin desalinización; pruebas de diferencias, fragmentos y abstención.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_structure_check.py y tests/server/test_harness_chat.py

### tests/conversation/test_evaluation_status.py

- Origen: código nuevo en MolChat para la herramienta de solo lectura `get_evaluation_status`.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: pruebas de resultado exitoso con su advertencia, tarea en curso, tarea ajena o inexistente, identificador no válido, sesión ausente y respuesta incompatible.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_evaluation_status.py

### src/molchat_agent/conversation/explain_evaluation.py, tests/conversation/test_explain_evaluation.py, tests/conversation/test_number_guard_es.py, tests/server/test_explain_chat.py

- Origen: código nuevo en MolChat para explicar el resultado de una evaluación terminada con una herramienta de solo lectura (`explain_evaluation`), y ajustes del verificador de números de `evidence.py` para el español.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: los hechos se construyen desde una lista de campos permitidos de `GET /evaluation/status/{task_id}` (afinidad de Vina con sus parámetros, calibración del receptor, avisos científicos y vigencia del protocolo), cada uno con la condición que declara MolDesign; el verificador lee la coma decimal y el signo menos tipográfico, y compara los valores de la evaluación a la precisión con que se citan.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_explain_evaluation.py, tests/conversation/test_number_guard_es.py y tests/server/test_explain_chat.py

### src/molchat_agent/conversation/product_actions.py, tests/conversation/fake_moldesign.py, tests/conversation/test_product_actions.py, tests/server/test_product_actions_chat.py, ui/src/components/ActionProposalCard.tsx, ui/src/components/ActionProposalCard.test.tsx

- Origen: código nuevo en MolChat para proponer, con confirmación de la persona, guardar una corrida en Moldex y pedir un vídeo a Molcy con su receta de presentación (`save_to_moldex`, `request_molcy_video`, `get_molcy_video_status`), y la tarjeta de confirmación de la interfaz.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: las herramientas comprueban sin efectos (corrida terminada, fuente en Moldex, escena, GPU) y dejan una propuesta en memoria; solo el clic de la persona en `/v1/actions/{id}/confirm` llama a MolDesign con su sesión (`POST /history/save`, `POST /molcy/trabajos`). El simulador de MolDesign de las pruebas sigue las formas leídas de sus routers; la receta cosmética se envía tal como Molcy la valida y el cierre de MolDesign no tiene campo propio.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_product_actions.py, tests/server/test_product_actions_chat.py y ui/src/components/ActionProposalCard.test.tsx

### src/molchat_agent/conversation/compare_poses.py, tests/conversation/test_compare_poses.py, tests/conversation/fixtures/pose_comparison.json, tests/server/test_compare_poses_chat.py

- Origen: código nuevo en MolChat para comparar dos poses de una evaluación terminada con una herramienta de solo lectura (`compare_poses`): la energía de Vina, los controles físicos y el selector que MolDesign declara, y la diferencia de los contactos de cada pose calculada en código.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: los hechos se construyen desde una lista de campos permitidos de `GET /evaluation/pose-comparison/{task_id}` y `GET /evaluation/interactions/{molecule_id}`; `physically_valid` se deriva del estado (solo `passed`) y no se copia. El archivo `pose_comparison.json` lo generó la derivación real de MolDesign (`compare_two_poses`) sobre los escenarios de su archivo dorado; los dos casos de RMSD (`rmsd_de_la_mejor_pose` y `rmsd_entre_dos_que_no_son_la_mejor`) parten del escenario `todas_pasan` con el protocolo de una búsqueda única de Vina y las cotas de la corrida real de 8T69 (2,251 y 4,259 Å). Los otros dos (`rmsd_medido_con_la_mejor` y `rmsd_medido_entre_dos_que_no_son_la_mejor`) añaden `difference.pose_rmsd_between_poses`, que `rmsd_between_poses` de MolDesign midió sobre el `poses.sdf` real de esa corrida (poses 1-2 y 2-3, cuyas coordenadas no viajan en este repositorio); `checks_detail` sale de la misma derivación. Las listas de contactos de `REAL_8T69` en `test_compare_poses_chat.py` son las que ProLIF 2.1.0 midió en MolDesign sobre las poses 1 y 2 (5 y 7 contactos; `backend/tests/test_contactos_reales_8t69.py`). Las listas `REAL_8T69_POSE_2` y `REAL_8T69_POSE_3` de `fake_moldesign.py` son los contactos de las poses 2 y 3 con los índices atómicos y los ángulos que ProLIF 2.1.0 reportó en MolDesign (volcados del analizador real sobre el bolsillo de `backend/tests/data/interacciones_8t69/`; los ángulos del enlace de hidrógeno y del contacto halógeno de la pose 3 se recalcularon sin ProLIF en `test_contactos_reales_8t69.py`); `ligand_species` de los casos `rmsd_*` sale del estado del ligando que esa corrida guardó (dimorphite-dl a pH 7,4, 2 alternativas). La frase del RMSD entre poses, la de los controles físicos, la de los criterios de conteo, la de los átomos en común, la de la especie acoplada y la advertencia de cero contactos las escribe el host, no el modelo, y se añaden una sola vez. Las cifras verificadas de un turno se guardan en el mensaje del asistente (`verified_numbers`, `server/app.py`, `conversation/memory.py`).
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_compare_poses.py y tests/server/test_compare_poses_chat.py

### src/molchat_agent/conversation/property_methods.py, tests/conversation/test_property_methods.py, tests/server/test_property_differences_chat.py

- Origen: código nuevo en MolChat para explicar una diferencia entre PubChem y MolDesign (TPSA, aceptores de hidrógeno) solo cuando una variante calculada por MolDesign la reproduce, y para leer `variants` de `POST /molchat-host/properties` (`clean_variants` en `conversation/tools.py`).
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: la nota se escribe en el host a partir de las cifras y los métodos que MolDesign declara; compara redondeando a la precisión que imprime PubChem y se abstiene sin variante, sin diferencia o sin enlace por el SMILES exacto.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_property_methods.py y tests/server/test_property_differences_chat.py

### src/molchat_agent/workflows/__init__.py, src/molchat_agent/workflows/iteration.py, tests/workflows/test_iteration.py

- Origen: código nuevo en MolChat, escrito durante el hackathon (2026-11-02), para ejecutar una iteración de moléculas aprobada una sola vez: el plan cerrado (`IterationSpec`, `moldesign.molchat.iteration/1`), la regla de parada y el bucle determinista (`IterationRunner`).
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: el plan se valida antes de mostrarse y su huella SHA-256 liga la aprobación; una molécula cumple solo si la energía de Vina de su mejor pose está en el umbral y los controles físicos de esa pose están en `passed`, ambas leídas de MolDesign. Cada molécula es un intento aislado: un fallo se registra y el bucle sigue, `busy` se reintenta y `unknown` nunca. MolChat no calcula ninguna energía ni control.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_iteration.py

### src/molchat_agent/workflows/notebook.py, src/molchat_agent/workflows/deliverable.py, tests/workflows/test_notebook_and_deliverable.py

- Origen: código nuevo en MolChat (2026-11-02) para escribir el cuaderno del agente (JSON, Markdown y PDF opcional con `reportlab`) y el ZIP de entrega.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: el cuaderno lo escribe el host desde el registro de la corrida, nunca el modelo; el PDF es determinista para una misma entrada. El ZIP ordena sus entradas con marcas de tiempo fijas, inserta el paquete de Preparación de MolDesign byte a byte sin abrirlo y declara en `missing`, con su motivo, lo que no está; `verify_deliverable` recalcula los SHA-256 del `MANIFEST.json`.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_notebook_and_deliverable.py

### src/molchat_agent/workflows/service.py, src/molchat_agent/workflows/tool.py, tests/workflows/test_service.py, tests/server/test_workflow_chat.py, tests/server/test_workflow_preparation.py

- Origen: código nuevo en MolChat (2026-11-02) para proponer la iteración desde el modelo (`propose_iteration`), ejecutarlo contra MolDesign y relevar a la ventana del anfitrión las acciones que solo ella puede hacer (crear el caso, cargar un SMILES, asignar el receptor, evaluar y auditar en Preparación).
- Commit de MolDesign: N/A; integración mediante mensajes del anfitrión (`docs/HOST_CONTRACT.md`) y los endpoints de MolDesign que el producto ya expone (historial, vídeo de Molcy, auditoría y paquete de Preparación).
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: el modelo solo extrae parámetros; el clic de la persona debe traer la huella del plan. La auditoría de Preparación llega con la proyección que construye la ventana, y el estado que se registra es el que dicta MolDesign, no el de la ventana; el paquete exportado se conserva intacto. Si la ventana desaparece, el plan se cancela.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_service.py, tests/server/test_workflow_chat.py y tests/server/test_workflow_preparation.py

### tests/conversation/test_tool_loop_number_boolean.py

- Origen: pruebas nuevas en MolChat (2026-11-02) de los argumentos `boolean` y `number` del validador de esquemas cerrados de `conversation/tool_loop.py`.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: un número se acepta dentro de su rango (también escrito como texto con punto decimal) y se rechaza fuera de él, si es `NaN`, booleano, nulo, lista o texto con coma o notación científica; un esquema de número sin cotas no se acepta; un booleano solo admite `true` o `false`.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_tool_loop_number_boolean.py

### ui/src/components/IterationCard.tsx, ui/src/components/IterationCard.test.tsx, ui/src/lib/preparationHost.ts, ui/src/lib/preparationHost.test.ts

- Origen: código nuevo en MolChat (2026-11-02) para la tarjeta de aprobación de la iteración y el puente de la acción de host `audit_case_preparation`.
- Commit de MolDesign: N/A
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: la tarjeta muestra todo el plan, envía la huella con el único clic y sigue la iteración en una tabla en vivo; relevan al anfitrión sus peticiones con el mismo apretón de origen que los demás puentes y rechazan respuestas de otro origen, de otra petición o con un estado fuera de contrato.
- Licencia resultante: GPL-3.0-or-later
- Tests: ui/src/components/IterationCard.test.tsx y ui/src/lib/preparationHost.test.ts

### src/molchat_agent/workflows/evaluation.py, tests/workflows/test_evaluation.py, ui/src/lib/caseStatusHost.ts, ui/src/lib/caseStatusHost.test.ts

- Origen: código nuevo en MolChat (2026-11-03) tras el primer ensayo en la app: la evaluación de una molécula como pieza aislada y la acción de host de sólo lectura `case_status`.
- Commit de MolDesign: N/A; el anfitrión contesta `case_status` desde su espacio de casos con las mismas señales que deciden `busy` (`docs/HOST_CONTRACT.md`).
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: el resultado y la energía de Vina se leen del backend por `task_id`; la disponibilidad del caso se pregunta a la ventana sólo si la iteración sigue; cada lectura guarda sus tiempos. Con una ventana que no conoce la pregunta se repite la carga mientras diga `busy`; `unknown` nunca se repite.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_evaluation.py, tests/workflows/test_iteration.py y ui/src/lib/caseStatusHost.test.ts

### ui/src/lib/molcyHost.ts, ui/src/lib/molcyHost.test.ts

- Origen: código nuevo en MolChat (2026-11-03) tras el segundo ensayo en la app: el puente de la acción de host `molcy_render`, para que el vídeo lo prepare la pestaña de Molcy a la vista.
- Commit de MolDesign: N/A; la pestaña de Molcy elige la corrida, la escena y el formato y pulsa su propio botón (`docs/HOST_CONTRACT.md`).
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: sólo viaja el `job_id` que empezó la pestaña o el motivo por el que no pudo; una respuesta de otro origen, de otra petición o fuera de contrato se ignora, y el silencio es «unknown», que nunca se repite.
- Licencia resultante: GPL-3.0-or-later
- Tests: ui/src/lib/molcyHost.test.ts, ui/src/components/IterationCard.test.tsx y tests/workflows/test_iteration.py

### tests/workflows/test_video_presentation.py, ui/src/lib/hostNotify.ts, ui/src/lib/hostNotify.test.ts

- Origen: código nuevo en MolChat (2026-11-03) tras el tercer ensayo en la app: la presentación completa de Molcy pedida desde el chat y los avisos de descarga para el panel de actividad del anfitrión.
- Commit de MolDesign: N/A; la pestaña de Molcy aplica la presentación con su esquema `moldesign.presentacion/1` y el anfitrión pinta los avisos con sus propios textos (`docs/HOST_CONTRACT.md`).
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: los controles y los colores `#RRGGBB` se validan en el plan, que la huella liga a la aprobación; lo que Molcy no tiene se rechaza antes de la tarjeta. Los avisos sólo llevan una fase cerrada y un nombre de archivo.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_video_presentation.py y ui/src/lib/hostNotify.test.ts

### src/molchat_agent/workflows/run_record.py, tests/workflows/test_run_record.py, tests/server/test_workflow_sources.py

- Origen: código nuevo en MolChat (2026-11-03) para que el cuaderno conserve lo que MolDesign dijo de cada corrida (protocolo ejecutado, avisos científicos, especie acoplada y receptor) y de qué consulta de PubChem salió cada SMILES, en vez de tirarlo tras leer el número.
- Commit de MolDesign: N/A; los campos se leen del resultado de la corrida que devuelve el backend de MolDesign por `task_id`.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: nada se calcula ni se interpreta; los campos se copian acotados, un campo enorme se sustituye por su tamaño y su hash, y lo que la corrida no guardó queda «no registrado». Cada molécula del plan se liga a la consulta de PubChem cuyo SMILES coincide literalmente; dos compuestos con el mismo SMILES se declaran ambiguos.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_run_record.py y tests/server/test_workflow_sources.py

### src/molchat_agent/lang.py, tests/workflows/test_english.py

- Origen: código nuevo en MolChat (2026-11-03) para que un plan propuesto en inglés se ejecute, se escriba y se entregue en inglés: el idioma del turno (`lang.py`, una variable de contexto) y las pruebas de todo lo que lo usa.
- Commit de MolDesign: N/A; MolChat pide a MolDesign sus avisos en el idioma del chat con la cabecera `Accept-Language`, y la traducción la hace MolDesign.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: comprueba el idioma del turno y del plan, el cuaderno y su PDF sin castellano propio, los nombres de la entrega, la severidad de los avisos, el estado de Preparación como lo nombra MolDesign y la escena de Molcy como la nombra su pestaña.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_english.py


### tests/workflows/test_recorded_delivery.py

- Origen: código nuevo en MolChat (2026-11-03) para publicar en `kit/vmat2-run/` la entrega real de la corrida grabada en el vídeo de la demo y vigilar que siga siendo la misma.
- Commit de MolDesign: N/A; la entrega la escribió MolChat y su paquete de Preparación lo exportó MolDesign, y los dos van intactos.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: comprueba que el ZIP tiene el SHA-256 que citan los documentos, que cada pieza coincide con su manifiesto (`verify_deliverable`), que las copias del cuaderno y del manifiesto junto al ZIP son sus mismos bytes y que el cuaderno dice lo que los documentos cuentan de la corrida.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/workflows/test_recorded_delivery.py

### benchmarks/run_benchmark.py, benchmarks/run_live.py, benchmarks/render_results.py, benchmarks/verify_artifacts.py, benchmarks/smoke_sidecar.py

- Origen: código nuevo en MolChat (2026-11-03) para organizar tests existentes y registrar mediciones reales con el harness de producción y el proveedor ya autorizado por la cuenta.
- Commit de MolDesign: N/A; las consultas reales usan el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: selección y agregación de pytest, trazas sanitizadas del protocolo, medición de latencias, comprobaciones de contratos de tarea, tablas, gráficas y verificación de artefactos. Las pruebas originales conservan su oráculo; las simulaciones y las llamadas reales se publican por separado.
- Licencia resultante: GPL-3.0-or-later
- Tests: benchmarks/scenarios.json reutiliza tests/conversation, tests/workflows, tests/server y tests/adversarial; benchmarks/prompts.json define los contratos de las pruebas reales; benchmarks/verify_artifacts.py comprueba las entregas y sus hashes. tests/test_check_scripts.py cubre la procedencia sin Git y benchmarks/smoke_sidecar.py verifica el sidecar real en loopback sin guardar su sesión.

### src/molchat_agent/conversation/lab_tools.py, tests/server/test_lab_tools.py

- Origen: código nuevo en MolChat (2026-11-27) con herramientas de laboratorio de sólo lectura sobre el host.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: lista casos y evaluaciones, consulta recibo, contactos, preparación, SAR y recursos del equipo sin modificar datos.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_lab_tools.py

### src/molchat_agent/conversation/analog_tools.py

- Origen: código nuevo en MolChat (2026-11-27) para validar análogos propuestos con RDKit en la máquina.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: canoniza, describe y filtra con PAINS y Brenk; no predice actividad ni afinidad.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_lab_tools.py

### src/molchat_agent/conversation/external_science.py, tests/conversation/test_external_science.py

- Origen: código nuevo en MolChat (2026-11-27) para consultar ChEMBL y RCSB PDB con permiso por cuenta.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: no envía nada sin el permiso del host; declara cuánto revisó, qué omitió y cuándo el compuesto es aproximado.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/conversation/test_external_science.py, tests/server/test_lab_tools.py

### tests/server/test_saved_plans.py

- Origen: pruebas nuevas en MolChat (2026-11-27) de los planes guardados y reutilizables.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: guarda, lista y reutiliza planes por cuenta.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/server/test_saved_plans.py

### tests/providers/test_limite_de_salida.py

- Origen: pruebas nuevas en MolChat (2026-11-30) del límite de salida por proveedor.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: escalera en línea y tope de 8192 sólo en modelos locales pequeños.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_limite_de_salida.py

### tests/providers/test_espera_local.py

- Origen: pruebas nuevas en MolChat (2026-11-30) de la espera de un proveedor local.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: espera larga para modelos locales y mensaje propio cuando se agota.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/providers/test_espera_local.py

### scripts/resilience_100_live.py

- Origen: código nuevo en MolChat (2026-11-28) para sondear el sidecar real con cien peticiones.
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: envía las sondas a un sidecar en marcha y clasifica respuestas, abstenciones y fallos.
- Licencia resultante: GPL-3.0-or-later
- Tests: ejecución manual; no forma parte de la suite.

### tests/test_qa_p0_p1_fixes.py, tests/test_ronda2_fixes.py

- Origen: pruebas nuevas en MolChat (2026-12-26/28) de regresión para las rondas de QA 1.0.4 (propiedades QED/Lipinski, SMILES no verificados, auditoría de preparación de caso, fotos de Molcy, importación externa y variantes de receptor).
- Commit de MolDesign: N/A; MolChat usa el contrato HTTP del backend sin copiar su implementación.
- Autoría: Johan Amezcua, con colaboración de un agente de código.
- Transformación: cobertura de regresión con transporte mock de httpx sobre contratos HTTP y herramientas del sidecar.
- Licencia resultante: GPL-3.0-or-later
- Tests: tests/test_qa_p0_p1_fixes.py, tests/test_ronda2_fixes.py
