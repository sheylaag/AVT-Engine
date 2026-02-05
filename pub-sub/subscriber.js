// engine/pub-sub/subscriber.js
// Subscriber del motor - Escucha "engine-run" y publica a "engine-results"

import { PubSub } from '@google-cloud/pubsub';
import HeimdalMotor from "../engine/heimdal-manager.js";
import { formatAnalysisResults } from "../engine/analysis-formatter.js";
import { formatDatalayerResults } from "../engine/datalayer-formatter.js";
import logger from "../utils/logger.js";
import * as debugWriter from "../utils/debug-writer.js";

const projectId = process.env.GOOGLE_CLOUD_PROJECT;
const subscriptionName = process.env.PUBSUB_SUBSCRIPTION_ENGINE || 'avt-engine-run-sub';
const resultsTopicName = process.env.PUBSUB_TOPIC_RESULTS || 'avt-enginer-results';

const pubsub = new PubSub({ projectId });

// Inicializar subscriber
const subscription = pubsub.subscription(subscriptionName, {
  flowControl: {
    maxMessages: 3,           // Solo 1 mensaje a la vez
    allowExcessMessages: false
  },
  ackDeadline: 120            // Timeout de 2 minutos
});

subscription.on('message', async (message) => {
  const messageStartTime = Date.now();
  
  try {
    // Parsear mensaje
    const data = JSON.parse(message.data.toString());
    
    logger.info("Mensaje recibido del backend con Payload:", JSON.stringify(data, null, 2));

    const { 
      scraping_cfg_id, 
      run_id, 
      url_id,
      url,
      providerConfig = [],
      modules = {},
      datalayer_name = null
    } = data;

    // Validaciones básicas
    if (!scraping_cfg_id || !run_id || !url_id || !url) {
      logger.error("Mensaje inválido: faltan campos requeridos", {
        has_scraping_cfg_id: !!scraping_cfg_id,
        has_run_id: !!run_id,
        has_url_id: !!url_id,
        has_url: !!url
      });
      message.ack(); // No reintentar mensajes inválidos
      return;
    }

    // Log de configuración
    logger.info(`Iniciando análisis:`, {
      scraping_cfg_id,
      run_id,
      url_id,
      url: url.substring(0, 100),
      providers: providerConfig.length,
      modules: {
        datalayer: modules.datalayer || false,
        analytics: modules.analytics || false,
        tms: modules.tms || false,
        mediaPixels: modules.mediaPixels || false,
        coreWebVitals: modules.coreWebVitals || false
      },
      datalayer_name
    });

    if (providerConfig.length === 0) {
      logger.warn(`No hay providers configurados`);
    }

    // Ejecutar análisis
    const motor = new HeimdalMotor(providerConfig);

    const analysisOptions = {
      datalayer: modules.datalayer || false,
      datalayer_name: datalayer_name,
      coreWebVitals: modules.coreWebVitals || false
    };
    
    let analysisResult;
    try {
      analysisResult = await motor.analyze(url, analysisOptions);
    } catch (error) {
      logger.error(`Error en motor.analyze():`, error);
      
      analysisResult = {
        success: false,
        error: error.message,
        errorType: 'MOTOR_ERROR',
        finalUrl: url,
        requests: [],
        datalayer: null
      };
    }

    // Formatear resultados
    const rows = formatAnalysisResults(
      scraping_cfg_id,
      run_id,
      url_id,
      analysisResult
    );

    // Formatear Datalayer
    let datalayerRows = null;
    if (analysisResult.datalayer && analysisResult.datalayer.success) {
      datalayerRows = formatDatalayerResults(
        scraping_cfg_id,
        run_id,
        url_id,
        analysisResult.datalayer
      );
    }

    // Procesar Core Web Vitals
    let coreWebVitalsData = null;
    if (analysisResult.coreWebVitals && analysisResult.coreWebVitals.success) {
      coreWebVitalsData = {
        scraping_cfg_id,
        run_id,
        url_id,
        ...analysisResult.coreWebVitals.vitals,
        timestamp: analysisResult.coreWebVitals.timestamp,
        metrics_captured: analysisResult.coreWebVitals.metrics_captured
      };
    }


    const duration = Date.now() - messageStartTime;


    // Publicar resultados al back
    try {
      const resultPayload = {
        scraping_cfg_id,
        run_id,
        url_id,
        url,
        timestamp: new Date().toISOString(),
        duration_ms: duration,
        
        success: analysisResult.success,
        status_code: analysisResult.statusCode || null,
        final_url: analysisResult.finalUrl || url,
        error: analysisResult.error || null,
        error_type: analysisResult.errorType || null,
        
        requests: rows,
        datalayer: datalayerRows,
        coreWebVitals: coreWebVitalsData
      };

      const resultBuffer = Buffer.from(JSON.stringify(resultPayload));
      const messageId = await pubsub.topic(resultsTopicName).publishMessage({
        data: resultBuffer,
        attributes: {
          scraping_cfg_id: String(scraping_cfg_id),
          run_id: String(run_id),
          url_id: String(url_id),
          success: String(analysisResult.success),
          timestamp: new Date().toISOString()
        }
      });

      logger.info(`Resultados publicados`);

    } catch (publishError) {
      logger.error(`Error publicando resultados:`, publishError);
      // Lanzar error para hacer nack y reintentar
      throw publishError;
    }

    // Mensaje procesado correctamente
    message.ack();
    logger.info(`Análisis completo para url_id=${url_id}`);

  } catch (error) {
    const duration = Date.now() - messageStartTime;
    logger.error(`Error crítico procesando mensaje (${duration}ms):`, {
      error: error.message,
      stack: error.stack
    });
    
    message.nack(); // Reintentar de nuevo
  }
});

subscription.on('error', (error) => {
  logger.error('Error en subscription:', error);
});
