# Finanzas

App Android de finanzas personales para Paraguay. Funciona sin internet y guarda todos los datos en el teléfono.

## Qué hace

- **Cuentas en guaraníes y en dólares.** Cada cuenta tiene su moneda; los montos nunca se convierten y los totales se muestran por moneda.
- **Movimientos:** ingresos, gastos y transferencias entre cuentas.
- **Subdivisiones** dentro de una cuenta, para separar el dinero por destino.
- **Pagos del mes:** la lista de lo que se paga todos los meses (alquiler, luz, internet).
  - Tildar un pago registra el gasto o la transferencia en la cuenta; destildarlo lo deshace. También se puede solo marcar.
  - Cada mes empieza sin tildes y los meses anteriores quedan para consultar.
  - Muestra cuánto falta pagar, el total abonado y lo que queda del disponible del mes.
  - Las cuotas de los préstamos aparecen solas en la lista.
- **Préstamos** con pago de cuotas, la fecha de la próxima y aviso de las atrasadas.
- **Categorías** de ingresos y gastos, con gastos fijos.
- **Extractos en PDF** por día, semana, mes, año o un rango elegido, de todas las cuentas o de una sola.
- **Backup:** exporta todos los datos a un archivo y los vuelve a importar.
- **Personalización desde Ajustes:**
  - el fondo de la app se cambia por cualquier foto del teléfono, con el brillo regulable, y se puede volver al fondo original;
  - también se eligen los colores de la app (principal, ingresos, gastos y transferencias).

## Privacidad

- **Sin servidor.** Todos los datos viven en el teléfono.
- **Sin internet.** La app no pide el permiso de internet, así que Android no la deja conectarse a la red. La tipografía y todo el contenido van dentro de la app.
- **Sin copias en la nube.** Android no copia los datos de la app a la nube. Al configurar un teléfono nuevo, el traspaso directo de equipo a equipo sí puede llevarlos; se puede impedir en `android/app/src/main/res/xml/data_extraction_rules.xml`.
- **Los datos entran y salen solo cuando el usuario quiere:**
  - «Exportar Backup» genera un archivo y abre el menú de compartir de Android;
  - «Importar Backup» lee un archivo que el usuario elige;
  - «Traer la lista de la app Pagos Mensuales» lee, del mismo modo, el respaldo de esa otra app;
  - «Descarga de extracto» arma el PDF en el propio teléfono y lo entrega igual que el backup.
- **Sin datos de fábrica.** Una instalación nueva arranca con una cuenta de efectivo y categorías de ejemplo.

## Instalación

El APK no se distribuye: se compila desde este código y se firma con una llave propia (ver [Compilar el APK](#compilar-el-apk)). Funciona en Android 8 o superior.

Para pasar los datos de un teléfono a otro, exportar un backup en el primero e importarlo en el segundo.

## Cómo está hecha

La interfaz es una aplicación web (React 19, Vite, Tailwind CSS) que [Capacitor](https://capacitorjs.com/) empaqueta dentro del APK. Los datos se guardan en IndexedDB, la base de datos local del WebView.

## Desarrollo

Requiere Node 24 o superior. Durante el desarrollo la interfaz se abre en el navegador.

```bash
npm ci
npm run dev        # la interfaz en el navegador, con recarga al guardar
npm test           # tests (Vitest)
npm run lint       # ESLint
npm run build      # versión web en dist/, para pruebas
```

## Compilar el APK

Requiere JDK 21 y el SDK de Android con la plataforma 37.

1. Indicar dónde está el SDK en `android/local.properties`:

   ```properties
   sdk.dir=C\:\\Android\\Sdk
   ```

2. Crear una llave de firma propia, **fuera del repositorio**:

   ```bash
   keytool -genkeypair -keystore mi-llave.jks -storetype PKCS12 -alias finanzas -keyalg RSA -keysize 4096 -validity 10950
   ```

3. Crear `android/keystore.properties` (ignorado por git):

   ```properties
   storeFile=C:/ruta/a/mi-llave.jks
   storePassword=...
   keyAlias=finanzas
   keyPassword=...
   ```

4. Compilar:

   ```bash
   npm run apk
   ```

   El APK firmado queda en `android/app/build/outputs/apk/release/app-release.apk`.

**Guardar la llave y su contraseña.** Android solo acepta una actualización si está firmada con la misma llave que la versión instalada. Si se pierde, hay que desinstalar la app, y con ella se van los datos que no se hayan exportado.

La versión de la app sale del campo `version` de `package.json`.

`npm run build:android` compila la interfaz en `dist-android/` y la copia dentro del proyecto Android; sirve para abrir `android/` en Android Studio.

## Ícono

El ícono se dibuja en tres SVG de `assets/` (frente, fondo y versión monocroma para los íconos con tema de Android). `npm run icons` genera a partir de ellos todos los tamaños del ícono y de la pantalla de inicio; necesita Microsoft Edge instalado.
