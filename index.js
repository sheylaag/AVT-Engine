// engine/index.js
import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import './pub-sub/subscriber.js';
import logger from './utils/logger.js';

const projectId = process.env.GOOGLE_CLOUD_PROJECT;

if (!projectId) {
  logger.error('❌ GOOGLE_CLOUD_PROJECT no está definido en .env');
  logger.error('❌ Crea un archivo .env con: GOOGLE_CLOUD_PROJECT=your-project-id');
  process.exit(1);
}

logger.info('🚀 Motor Heimdal iniciado');
logger.info(`📡 Proyecto: ${projectId}`);
logger.info(`🔔 Subscription: ${process.env.PUBSUB_SUBSCRIPTION_ENGINE || 'avt-engine-run-sub'}`);
logger.info(`📤 Topic resultados: ${process.env.PUBSUB_TOPIC_RESULTS || 'avt-enginer-results'}`);

// ===================================
// SERVIDOR HTTP PARA CLOUD RUN
// ===================================
// Cloud Run requiere que el contenedor escuche en un puerto HTTP
// Este servidor solo responde a health checks, el trabajo real se hace via Pub/Sub

const PORT = process.env.PORT || 8080;
const HOST = '0.0.0.0';

const server = http.createServer((req, res) => {
  // Health check endpoint
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'healthy',
      service: 'avt-motor',
      timestamp: new Date().toISOString(),
      subscription: process.env.PUBSUB_SUBSCRIPTION_ENGINE || 'avt-engine-run-sub',
      project: projectId
    }));
  } else {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: 'Not Found',
      message: 'This is a Pub/Sub worker. Use /health for health checks.'
    }));
  }
});

server.listen(PORT, HOST, () => {
  logger.info(`✅ HTTP server listening on http://${HOST}:${PORT}`);
  logger.info(`🏥 Health check: http://${HOST}:${PORT}/health`);
  logger.info('✅ Listo para recibir mensajes de Pub/Sub...\n');
});

// Mantener proceso vivo
process.on('SIGTERM', () => {
  logger.info('🛑 SIGTERM recibido, cerrando...');
  server.close(() => {
    logger.info('✅ Servidor HTTP cerrado');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('🛑 SIGINT recibido, cerrando...');
  server.close(() => {
    logger.info('✅ Servidor HTTP cerrado');
    process.exit(0);
  });
});

// Manejo de errores no capturados
process.on('unhandledRejection', (reason, promise) => {
  logger.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  logger.error('❌ Uncaught Exception:', error);
});