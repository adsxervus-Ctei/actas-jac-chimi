# Acta Comunal · Chimí

Aplicación web instalable para registrar reuniones de la Junta de Acción Comunal con entidades. Recoge las firmas y las fotos, y genera el acta en PDF con formato legal. Todo se guarda en el teléfono y funciona sin señal. El envío por correo sale de tu Gmail.

## 1. Publicarla en GitHub Pages

1. En GitHub, crea un repositorio nuevo, por ejemplo `actas-jac-chimi`.
2. Sube **todo el contenido** de esta carpeta a la raíz del repositorio: `index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, y las carpetas `vendor/`, `icons/` y `apps-script/`.
3. Entra a **Settings → Pages**. En *Source* elige `Deploy from a branch`, la rama `main` y la carpeta `/ (root)`, y guarda.
4. Al cabo de uno o dos minutos la aplicación queda en `https://TU-USUARIO.github.io/actas-jac-chimi/`.
5. Ábrela **una vez con señal** en cada celular que la vaya a usar. En Chrome, entra al menú ⋮ y toca **Agregar a la pantalla principal**. Desde ese momento abre aunque no haya señal.

## 2. Configurar el envío por correo (Gmail)

1. Entra a <https://script.google.com> con el Gmail desde el que saldrán los correos y crea un **Proyecto nuevo**.
2. Borra lo que trae el editor y pega el contenido de `apps-script/Code.gs`.
3. En la línea `const CLAVE = 'CAMBIA-ESTA-CLAVE';` escribe una clave larga que solo tú conozcas.
4. Guarda. En la lista de funciones elige **autorizar**, toca **Ejecutar** y acepta los permisos. Google mostrará la advertencia «app no verificada»: entra a *Configuración avanzada* y luego a *Ir a…*. Es normal, porque el script es tuyo.
5. Toca **Implementar → Nueva implementación**. En el engranaje elige **Aplicación web**.
   - *Ejecutar como:* **Yo**
   - *Quién tiene acceso:* **Cualquier persona**
6. Copia la URL que termina en `/exec`.
7. En la aplicación, entra a **☰ Menú → Ajustes**. Pega la URL, escribe la misma clave y toca **Probar conexión**.

Cada participante recibe su propio correo con el PDF adjunto, y nadie ve los correos de los demás. Una cuenta gratuita de Gmail puede enviar unos **100 correos al día**.

Si después cambias el código del script, entra a **Implementar → Administrar implementaciones → Editar → Nueva versión**. Así la URL sigue siendo la misma.

## 3. Cómo se usa en la reunión

| Pestaña | Qué se hace |
|---|---|
| **Reunión** | Nombre exacto de la Junta, número del acta, fecha, horas, quién preside y quién hace de secretario. También el orden del día y las constancias iniciales. |
| **Asistentes** | Registra a cada persona al llegar: nombre, cargo, entidad, cédula y correo. |
| **Desarrollo** | Intervenciones con hora automática y los temas del caso, cada uno con una guía de preguntas y su respaldo legal. Por cada tema se anota el soporte entregado y se agregan fotos. Aquí también se marcan las situaciones para dejar constancia. |
| **Compromisos** | Los compromisos que hay que pedir, cada uno con su estado, responsable y fecha. |
| **Evidencias** | Foto de la planilla física firmada y de los documentos presentados. |
| **Acta** | Revisión, vista previa, **firmas en pantalla**, PDF, impresión, envío por WhatsApp y por correo. |

**Las firmas se toman al final**, después de leer el acta. Cada firma guarda el código del texto que se firmó. Si alguien cambia el acta después de firmada, el PDF indica que esa persona firmó una versión anterior. Si alguien no firma, se registra el motivo.

El PDF incluye en este orden:

1. Datos de la reunión.
2. Asistentes.
3. Orden del día.
4. Constancias.
5. Desarrollo por temas e intervenciones.
6. Compromisos, en tabla.
7. Compromisos que no se trataron.
8. Cierre.
9. Firmas.
10. Código de verificación.
11. Anexos fotográficos.

## 4. Respaldo

Los datos viven en el navegador del teléfono. Al terminar cada reunión entra a **☰ Menú → Guardar respaldo**. Se descarga un archivo `.json`: envíatelo por correo o por WhatsApp. Para recuperar la reunión, o pasarla a otro teléfono, usa **Cargar un respaldo**.

## 5. Notas legales

- Es un **acta de reunión con entidades**, no un acta de asamblea. Por eso no exige quórum de afiliados.
- La firma acredita asistencia y no implica aprobación. Esa constancia viene marcada por defecto.
- La reunión no sustituye la respuesta escrita al derecho de petición.
- El nombre de la Junta debe escribirse **exactamente como aparece en el certificado de existencia y representación**.
