require('reflect-metadata');
const { Module, Controller, Get } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const path = require('path');
class HealthController { health() { return { status: 'ok', app: 'store-hub-demo' }; } }
Controller('api/health')(HealthController);
Get()(HealthController.prototype, 'health', Object.getOwnPropertyDescriptor(HealthController.prototype, 'health'));
class AppModule {}
Module({ controllers: [HealthController] })(AppModule);
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useStaticAssets(path.join(__dirname, 'public'));
  await app.listen(process.env.PORT || 3000, '0.0.0.0');
}
bootstrap().catch(console.error);
