# Finanzas

App de finanzas personales para Paraguay: cuentas en guaraníes y dólares, movimientos, transferencias, subdivisiones dentro de una cuenta, préstamos, categorías y extractos en PDF por período y cuenta.

Funciona como PWA en el navegador y como app Android (APK).

## Privacidad

- **Sin servidor.** Todos los datos viven en el dispositivo (IndexedDB).
- **Sin internet.** La app Android no pide el permiso de internet, así que el sistema no la deja conectarse a la red. La tipografía y todo el contenido van empaquetados.
- **Sin copias en la nube.** Android no copia los datos de la app a la nube. Al configurar un teléfono nuevo, el traspaso directo de equipo a equipo sí puede llevarlos; se puede impedir en `android/app/src/main/res/xml/data_extraction_rules.xml`.
- **Los datos entran y salen solo cuando el usuario quiere:** «Exportar Backup» genera un archivo y abre el menú de compartir; «Importar Backup» lee un archivo que el usuario elige; «Descarga de extracto» arma un PDF en el propio dispositivo y lo entrega igual que el backup.
- La app nunca trae datos empaquetados: una instalación nueva arranca con una cuenta de efectivo y categorías de ejemplo.

## Desarrollo

Requiere Node 24 o superior.

```bash
npm ci
npm run dev        # servidor de desarrollo
npm test           # tests (Vitest)
npm run lint       # ESLint
npm run build      # PWA en dist/
```

## APK de Android

La app se empaqueta con [Capacitor](https://capacitorjs.com/). Requiere JDK 21 y el SDK de Android con la plataforma 37.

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

`npm run build:android` compila la web en `dist-android/` (sin *service worker*) y la copia dentro del proyecto Android; sirve para abrir `android/` en Android Studio.
