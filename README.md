# Mi Neuroseguimiento

Diario personal de seguimiento neurológico con instrumentos clínicos validados,
diseñado para llevar a la consulta con el especialista.

**Versión:** núcleo 2.2 · capa de ampliación v3.10 · **Revisión:** 2026-12
**Autoría:** Miguel Ángel Layunta López

---

## Qué es

Una aplicación web progresiva (PWA) que permite a una persona con una
enfermedad neurológica registrar su evolución y generar un informe
estructurado de una página para su neurólogo.

Funciona sin conexión, sin servidor y sin cuenta de usuario. Todos los datos
permanecen en el navegador del dispositivo.

Se organiza en dos capas:

- **Núcleo (`index.html`)**: diario, patologías, mediciones, cuestionarios,
  medicación, informe, emergencia y ajustes.
- **Capa de ampliación (`mejoras-v3.js`)**: mediciones avanzadas con bandas
  orientativas, pestaña de Comunicación y exportación FHIR R4. Añade
  funciones sin tocar el núcleo; si este archivo falta, la aplicación
  sigue funcionando con su versión básica.

## Qué no es

- No es un producto sanitario. No tiene marcado CE ni ha sido evaluado por
  ninguna agencia reguladora.
- No diagnostica, no interpreta clínicamente los resultados y no recomienda
  cambios de tratamiento.
- No detecta emergencias ni envía avisos automáticos.
- No sustituye la valoración de un profesional sanitario.

## Características

| Área | Detalle |
|---|---|
| Catálogo clínico | 19 patologías agrupadas en 7 familias |
| Instrumentos | 4 escalas operativas en el núcleo (PHQ-2, GAD-2, Epworth, Fatiga-NRS), con ventana temporal y cita bibliográfica |
| Diario | Síntomas, episodios, mejorías y posibles efectos adversos |
| Mediciones | 11 variables del núcleo, con contexto y protocolo; panel avanzado (glucemia, SpO₂, pulsaciones) con bandas orientativas, gráfica, tendencia y CSV |
| Bienestar | Estado percibido y horas de sueño |
| Medicación | Pautas activas, calendario diario de tomas (sí / no / parcial) |
| Comunicación | Equipo clínico, envío del informe por WhatsApp o correo, bandeja de salida sin conexión y aviso SOS |
| Informe | Una página, con gráficas de evolución, vista previa e impresión |
| Interoperabilidad | Exportación FHIR R4: Paciente, Conditions, MedicationStatements y Observations con códigos LOINC y unidades UCUM |
| Accesibilidad | Objetivos táctiles de 46 px, `aria-live`, `focus-visible` |
| Tema | Modo claro y oscuro, con detección del sistema |
| Privacidad | Local-first, sin telemetría ni envío de datos |

## Instalación

### Uso local

1. Descarga `index.html` y `mejoras-v3.js` (juntos, en la misma carpeta).
2. Ábrelos con cualquier navegador moderno.

El núcleo funciona sin instalación ni conexión; la capa v3 requiere el
segundo archivo.

### Publicación web

1. Sube `index.html`, `mejoras-v3.js`, `sw.js`, `manifest.json` y la
   carpeta `icons/` a tu servidor o a GitHub Pages.
2. Añade `<link rel="manifest" href="./manifest.json">` dentro de `<head>`.
3. Accede por HTTPS para que se active el modo instalable.
4. Al publicar cambios, renombra la caché en `sw.js`
   (`mi-neuroseguimiento-vNN`) para forzar la actualización.

## Estructura del proyecto

```
/
├── index.html        Núcleo de la aplicación (con estilos y lógica)
├── mejoras-v3.js     Capa de ampliación v3 (mediciones avanzadas,
│                     comunicación, exportación FHIR)
├── sw.js             Service worker para uso sin conexión
├── manifest.json     Manifiesto de instalación PWA
├── icons/            Iconos de la aplicación
├── README.md         Este archivo
└── LICENSE           Condiciones de uso
```

## Rigor clínico

Cada instrumento declara su versión, su ventana temporal, su método de
puntuación, su cita bibliográfica completa y sus condiciones de licencia.

Los instrumentos cuya licencia no permite distribuir los ítems se publican
como ficha documentada, sin las preguntas. Es una decisión deliberada, no
una omisión. Consulta la sección **Método y validación** dentro de la
aplicación.

Las bandas de control del panel de mediciones avanzadas (glucemia, SpO₂,
pulsaciones) son **orientativas y configurables por el usuario**; no
sustituyen los objetivos que haya fijado su equipo sanitario. Los códigos
LOINC y unidades UCUM de la exportación FHIR deben ser confirmados por un
profesional antes de cualquier uso clínico formal.

## Privacidad

- Los datos se guardan en `localStorage`, sin cifrado.
- No hay servidor, ni cuentas, ni analítica, ni cookies de seguimiento.
- Las exportaciones (JSON y FHIR R4) se generan en el dispositivo y no se
  envían a ningún servicio: el usuario decide si las comparte y cómo.
- Los archivos exportados **no están cifrados y contienen datos
  identificativos** (nombre, medicación, medidas). Revísalos antes de
  enviarlos.
- La ubicación solo se solicita si el usuario pulsa el botón correspondiente.

## Estado del proyecto

Fase 1 (rigor clínico) en curso. La interoperabilidad (exportación FHIR R4)
está en validación con datos reales de seguimiento. Las fases de validación
profesional y cumplimiento legal/regulatorio están planificadas. Consulta
la hoja de ruta en la aplicación.

## Licencia

Todos los derechos reservados. Se concede permiso para uso personal y para
evaluación clínica o académica. Consulta `LICENSE`.

Los instrumentos clínicos incluidos conservan la autoría y las condiciones
de uso de sus autores originales. Esta licencia no concede ningún derecho
sobre ellos.