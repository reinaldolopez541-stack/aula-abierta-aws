# Aula Abierta: talleres profesionales en AWS

Aplicación académica serverless para publicar talleres, administrar el catálogo y registrar participantes. La infraestructura se define con AWS SAM y CloudFormation.

## Alcance implementado

- Sitio estático adaptable, privado en S3 y servido por CloudFront con HTTPS, OAC y política de encabezados de seguridad. CloudFront también enruta `/api/*` al API Gateway regional.
- API REST en API Gateway y Lambda para listar, filtrar, consultar, crear, modificar, cancelar y registrar participantes.
- Cognito User Pool, grupos de administradores y autorización JWT. Solo el grupo `admins` puede administrar talleres.
- DynamoDB bajo demanda con clave compuesta, índices de consulta por fecha y categoría, y escrituras transaccionales para cupos e inscripciones sin duplicados.
- EventBridge publica eventos de talleres e inscripciones. EventBridge Scheduler crea un recordatorio 24 horas antes de cada taller futuro; una regla entrega los eventos a un tema SNS para que el equipo se suscriba por correo o HTTPS.
- CloudWatch conserva logs por 30 días y vigila errores de API y Lambda. X-Ray registra trazas.
- Alias `live` de Lambda con despliegue canary y rollback asociado a alarmas de errores.
- WAF para CloudFront y presupuesto mensual con alerta por correo mediante Budgets, además de etiquetas `Project` / `Env`.
- Workflow de GitHub Actions para validación, pruebas, despliegue a `dev` y despliegue por tag a `prod`.

## Demostración local sin cargos

Abre `frontend/demo-local.html` con Edge, Chrome o Firefox. No requiere AWS, servidor, instalación ni acceso a Internet. Cambia el selector entre estudiante y administrador para mostrar inscripción, prevención de duplicados, creación y edición de talleres, cancelación y el aviso programado simulado. El panel de actividad representa los eventos que en AWS pasarían por EventBridge y SNS. Los datos quedan en el almacenamiento local del navegador; el botón **Reiniciar demo** los restaura.

Esta página es una simulación para exponer el flujo funcional. La aplicación de `frontend/index.html` es el frontend conectado a AWS que se despliega con la infraestructura.

## Demostración técnica con AWS Emulator (Windows, sin despliegue en AWS)

La carpeta `emulator/` prepara AWS Emulator para probar localmente el backend con APIs emuladas de DynamoDB y EventBridge. No se necesita cuenta AWS ni se crean recursos en la nube. Requiere Docker Desktop, Node.js 20 o posterior y conexión a Internet para construir la imagen y descargar dependencias. En Windows el emulador corre dentro de Docker. El script inicia con la telemetría desactivada. No hace falta instalar AWS CLI.

1. Abre Docker Desktop y espera a que indique que está iniciado.
2. Abre PowerShell en la carpeta `aws-workshops-app` y ejecuta:

   ```powershell
   .\emulator\start.ps1
   ```

   La primera ejecución construye la imagen; luego deja el emulador activo. No cierres esta ventana durante la demostración.
3. Abre una segunda ventana de PowerShell en la misma carpeta y prepara el entorno local:

   ```powershell
   .\emulator\use-emulator.ps1
   ```

   El script configura el SDK para que use el endpoint local y elimina credenciales AWS heredadas en esa ventana.
4. Instala las dependencias del backend:

   ```powershell
   Push-Location .\backend
   npm install
   Pop-Location
   ```

5. Crea los recursos básicos y ejecuta el flujo de prueba:

   ```powershell
   .\emulator\provision-core.ps1
   node .\emulator\demo-backend.js
   ```

   El primer comando crea una tabla DynamoDB con los índices de la aplicación y un bus EventBridge. El segundo crea un taller a través del handler real, lo consulta desde DynamoDB y publica el evento en EventBridge. El handler simula los claims de Cognito para el rol administrador; no crea un User Pool.
6. Para la demostración visual, abre `frontend/demo-local.html` en el navegador. Esa página simula Cognito, las notificaciones SNS y la agenda; es independiente del emulador.
7. Al terminar, detén el emulador con **Ctrl+C** en la primera ventana. Los recursos emulados se guardan en memoria y se borran al detenerlo.

El emulador verifica operaciones de APIs de AWS, no equivale a desplegar todo el template SAM. API Gateway, Lambda gestionada, Cognito, CloudFront, WAF, alarmas y presupuesto siguen siendo parte de la arquitectura propuesta y se presentan con el diagrama y la demo visual. La compatibilidad del emulador cambia por operación; consulta su [guía de fidelidad](https://docs.aws.amazon.com/emulator/latest/userguide/fidelity.html). AWS Emulator es para desarrollo y pruebas, no valida seguridad IAM ni sustituye pruebas en AWS.

## Arquitectura

```mermaid
flowchart LR
  B[Estudiante o administrador] --> CF[CloudFront HTTPS]
  CF --> S3[S3 privado para la web]
  B -->|JWT Cognito| API[API Gateway REST]
  API --> L[Lambda con alias live]
  L --> DDB[(DynamoDB)]
  L --> EB[EventBridge]
  EB --> SNS[SNS: notificaciones del equipo]
  L --> CW[CloudWatch y X-Ray]
  CF -. protección opcional .-> WAF[WAF]
```

## Requisitos

- Una cuenta o laboratorio de AWS con permisos para crear Cognito, API Gateway, Lambda, DynamoDB, EventBridge, SNS, CloudWatch, S3, CloudFront, IAM y CloudFormation.
- AWS CLI v2 configurado con un perfil o sesión AWS SSO.
- AWS SAM CLI y Node.js 20 o posterior.
- Para WAF de CloudFront, despliega el stack desde `us-east-1`. El sitio puede usar el dominio CloudFront asignado por AWS, por lo que no necesita dominio propio ni certificado ACM.

La aplicación no contiene claves AWS. Usa el perfil local o un rol OIDC para GitHub Actions. CloudFront, WAF, X-Ray, logs y las operaciones de AWS pueden generar cargos según uso. El parámetro obligatorio `BudgetEmail` envía una alerta cuando el gasto mensual real supera el 80% del presupuesto de referencia de USD 10. El presupuesto alerta, no limita el gasto.

## Despliegue manual

Desde esta carpeta, primero valida y compila:

```powershell
sam validate --lint --template-file template.yaml
sam build --template-file template.yaml
```

Despliega desarrollo. SAM mostrará y pedirá confirmación del change set. En una cuenta y región que todavía no tiene un rol de CloudWatch Logs para API Gateway, agrega `ConfigureApiGatewayAccountRole=true` una sola vez. Conserva `false` si ya existe uno:

```powershell
sam deploy --config-file samconfig.toml --config-env dev --region us-east-1 --parameter-overrides StageName=dev EnableWaf=true ConfigureApiGatewayAccountRole=true BudgetEmail=tu-correo@ejemplo.com
```

El despliegue de referencia activa WAF y requiere `us-east-1` para el Web ACL de CloudFront. WAF puede generar cargos. Si tu laboratorio no permite crear WAF, establece `EnableWaf=false` y declara esa limitación en la presentación. El presupuesto mensual y la alerta por correo son obligatorios.

API Gateway mantiene una sola configuración regional del rol de logs por cuenta. Si la región no tiene ya un rol de CloudWatch Logs para API Gateway, crea ese rol una vez durante el primer despliegue de `dev` con `ConfigureApiGatewayAccountRole=true`. Si ya existe, conserva `false` para no reemplazarlo. El stack retiene ese rol regional al eliminar `dev`; los demás stages reutilizan la configuración. Esta es una configuración compartida por las APIs REST de la cuenta en esa región. El rol limita sus permisos a los grupos `/aws/apigateway/workshops-*` de este proyecto.

Publica el frontend y carga su configuración desde los outputs del stack:

```powershell
./deploy-frontend.ps1 -Stage dev -Region us-east-1
```

Los valores que imprime CloudFormation incluyen `FrontendUrl`, `ApiUrl`, `UserPoolId` y `UserPoolClientId`.

### Crear usuarios de prueba

Las cuentas se crean desde AWS para evitar almacenar contraseñas o habilitar registros anónimos. Crea un usuario administrador y asígnalo al grupo `admins`:

```powershell
$region = 'us-east-1'
$pool = '<UserPoolId de CloudFormation>'
$email = 'admin@ejemplo.com'
$password = '<contraseña segura de prueba>'
aws cognito-idp admin-create-user --user-pool-id $pool --username $email --message-action SUPPRESS --region $region
aws cognito-idp admin-set-user-password --user-pool-id $pool --username $email --password $password --permanent --region $region
aws cognito-idp admin-add-user-to-group --user-pool-id $pool --username $email --group-name admins --region $region
```

Para un estudiante, repite los dos primeros comandos sin agregarlo al grupo `admins`. Ejecuta `aws configure sso` si usas un perfil SSO. No incluyas credenciales reales en el repositorio.

### Suscribir correo a notificaciones

Usa el output `NotificationsTopicArn`:

```powershell
aws sns subscribe --topic-arn '<NotificationsTopicArn>' --protocol email --notification-endpoint tu-correo@ejemplo.com --region us-east-1
```

AWS envía un enlace de confirmación a ese correo. El tema recibe los eventos de inscripción y cambios de talleres.

## API

| Método | Ruta | Acceso | Uso |
|---|---|---|---|
| GET | `/api/workshops` | Público | Lista paginada; acepta `limit`, `category` y `nextToken` |
| GET | `/api/workshops/{id}` | Público | Detalle de un taller |
| POST | `/api/workshops` | `admins` | Crea un taller |
| PUT | `/api/workshops/{id}` | `admins` | Actualiza campos del taller |
| DELETE | `/api/workshops/{id}` | `admins` | Cancela el taller sin borrar el historial |
| POST | `/api/workshops/{id}/register` | Usuario autenticado | Registra al usuario una sola vez y controla cupos |

Fechas en formato ISO 8601; `endAt` debe ser posterior a `startAt`. Los errores usan JSON con un campo `error`; la inscripción duplicada o los cupos agotados devuelven HTTP 409.

## CI/CD con GitHub Actions

Configura en el repositorio el secreto `AWS_ROLE_ARN` (rol de despliegue confiable mediante OIDC) y las variables `AWS_REGION` y `BUDGET_EMAIL`. El rol necesita permisos limitados para desplegar los recursos de esta solución y crear los roles Lambda (`iam:PassRole` limitado a esos roles). Habilita proveedor OIDC de GitHub en IAM y limita la confianza al repositorio y ramas de este proyecto. Protege el environment `production` con aprobación manual.

- Pull requests y pushes: instala dependencias, ejecuta pruebas y valida el template SAM.
- Push a `dev`: despliega el stack `workshops-dev` y sube el frontend.
- Tag `v*`: despliega `workshops-prod` y sube el frontend al environment `production`.

## Pruebas

```powershell
Push-Location backend
npm install
npm test
Pop-Location
```

Después de desplegar, la prueba de humo consulta el endpoint público:

```powershell
./scripts/smoke-test.ps1 -ApiUrl '<ApiUrl de CloudFormation>'
```

## Datos y decisiones

La tabla usa `PK=WORKSHOP#<id>` y `SK=META` para talleres; las inscripciones usan `SK=REG#USER#<sub de Cognito>`. El GSI1 ordena el catálogo general por fecha, y el GSI2 filtra por categoría. DynamoDB procesa la inscripción y el incremento de cupo como una transacción, con una condición que impide duplicados.

El navegador confirma inmediatamente la inscripción y EventBridge/SNS notifica a suscriptores del equipo. El MVP no envía un correo individual al estudiante. La web llama a la ruta `/api/*` de CloudFront en el mismo origen; el endpoint regional de API Gateway también permanece disponible para pruebas directas. La carga de evidencias o folletos a S3 con URL prefirmada queda para una fase posterior. No se configura un dominio propio porque requiere dominio y certificado ACM del usuario.

## Retirar el entorno de prueba

Después de guardar cualquier evidencia requerida, elimina cada stack para dejar de consumir recursos:

```powershell
aws cloudformation delete-stack --stack-name workshops-dev --region us-east-1
```

CloudFormation puede retener un bucket no vacío. Si ocurre, vacía el bucket de frontend que muestra el output `FrontendBucket` y vuelve a eliminar el stack.
