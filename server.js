require('reflect-metadata');
const { Module, Controller, Get } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const path = require('path');
const { api } = require('./lib/api');
// 내 컴퓨터에서 실행할 때만 쓰는 설정 파일입니다. 배포 환경은 Vercel의 환경 변수를 씁니다.
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* 파일이 없으면 넘어갑니다. */ }
class HealthController { health() { return { status: 'ok', app: 'ourside' }; } }
Controller('api/health')(HealthController);
Get()(HealthController.prototype, 'health', Object.getOwnPropertyDescriptor(HealthController.prototype, 'health'));
class AppModule {}
Module({ controllers: [HealthController] })(AppModule);
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useBodyParser('json', { limit: '4mb' });
  app.use('/api', api);
  app.useStaticAssets(path.join(__dirname, 'public'));
  await app.listen(process.env.PORT || 3000, '0.0.0.0');
}
bootstrap().catch(console.error);
