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

// ===================================
// INICIALIZAR SUBSCRIBER
// ===================================
const subscription = pubsub.subscription(subscriptionName, {
  flowControl: {
    maxMessages: 3,           // Solo 1 mensaje a la vez
    allowExcessMessages: false
  },
  ackDeadline: 120            // Timeout de 2 minutos
});

logger.info(`🔔 Iniciando subscriber del motor: ${subscriptionName}`);

subscription.on('message', async (message) => {
  const messageStartTime = Date.now();
  
  try {
    // Parsear mensaje
    const data = JSON.parse(message.data.toString());
    
    logger.info("📥 Mensaje recibido del backend");
    logger.info("📋 Payload:", JSON.stringify(data, null, 2));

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
      logger.error("❌ Mensaje inválido: faltan campos requeridos", {
        has_scraping_cfg_id: !!scraping_cfg_id,
        has_run_id: !!run_id,
        has_url_id: !!url_id,
        has_url: !!url
      });
      message.ack(); // No reintentar mensajes inválidos
      return;
    }

    // Log de configuración
    logger.info(`🚀 Iniciando análisis:`, {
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
      logger.warn(`⚠️ No hay providers configurados`);
    }

    // ===================================
    // EJECUTAR ANÁLISIS
    // ===================================
    const motor = new HeimdalMotor(providerConfig);

    const analysisOptions = {
      datalayer: modules.datalayer || false,
      datalayer_name: datalayer_name,
      coreWebVitals: modules.coreWebVitals || false
    };

    logger.info(`🔍 Analizando URL: ${url}`);
    
    let analysisResult;
    try {
      analysisResult = await motor.analyze(url, analysisOptions);
    } catch (error) {
      logger.error(`❌ Error en motor.analyze():`, error);
      
      analysisResult = {
        success: false,
        error: error.message,
        errorType: 'MOTOR_ERROR',
        finalUrl: url,
        requests: [],
        datalayer: null
      };
    }

    // ===================================
    // FORMATEAR RESULTADOS
    // ===================================
    const rows = formatAnalysisResults(
      scraping_cfg_id,
      run_id,
      url_id,
      analysisResult
    );

    // Debug: escribir archivos (solo en desarrollo)
    if (process.env.NODE_ENV === 'development') {
      debugWriter.writeAnalysisResult(url_id, url, analysisResult);
      debugWriter.writeFormattedRows(url_id, url, rows);
    }

    // ===================================
    // FORMATEAR DATALAYER
    // ===================================
    let datalayerRows = null;
    if (analysisResult.datalayer && analysisResult.datalayer.success) {
      datalayerRows = formatDatalayerResults(
        scraping_cfg_id,
        run_id,
        url_id,
        analysisResult.datalayer
      );
      
      logger.info(`📊 Datalayer capturado: ${analysisResult.datalayer.datalayer_name} (${datalayerRows.length} filas)`);

      // Debug (solo desarrollo)
      if (process.env.NODE_ENV === 'development') {
        debugWriter.writeDatalayerRows(url_id, url, datalayerRows);
      }
    }

    // ===================================
    // PROCESAR CORE WEB VITALS
    // ===================================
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
      
      logger.info(`📊 Core Web Vitals capturados: ${coreWebVitalsData.metrics_captured} métricas`);
    }


    // Debug: resumen completo (solo desarrollo)
    if (process.env.NODE_ENV === 'development') {
      debugWriter.writeSummary(url_id, url, analysisResult, rows, datalayerRows);
      debugWriter.cleanOldDebugFiles(20);
    }

    const duration = Date.now() - messageStartTime;

    // ===================================
    // LOG DE RESULTADOS
    // ===================================
    if (!analysisResult.success) {
      logger.error(`❌ URL ${url} falló después de ${duration}ms:`, {
        errorType: analysisResult.errorType,
        error: analysisResult.error,
        statusCode: analysisResult.statusCode
      });
    } else {
      logger.info(`✅ URL ${url} completada en ${duration}ms:`, {
        requests_captured: analysisResult.requests.length,
        rows_generated: rows.length,
        status_code: analysisResult.statusCode,
        datalayer_captured: !!datalayerRows,
        core_web_vitals_captured: !!coreWebVitalsData
      });
    }

    // ===================================
    // PUBLICAR RESULTADOS AL BACKEND
    // ===================================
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

      logger.info(`📤 Enviando resultados al backend (topic: ${resultsTopicName})...`);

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

      logger.info(`✅ Resultados publicados: ${messageId}`);

    } catch (publishError) {
      logger.error(`❌ Error publicando resultados:`, publishError);
      // Lanzar error para hacer nack y reintentar
      throw publishError;
    }

    // ===================================
    // ACK - Mensaje procesado correctamente
    // ===================================
    message.ack();
    logger.info(`🎉 Análisis completo para url_id=${url_id}`);

  } catch (error) {
    const duration = Date.now() - messageStartTime;
    logger.error(`❌ Error crítico procesando mensaje (${duration}ms):`, {
      error: error.message,
      stack: error.stack
    });
    
    // NACK - Reintentar más tarde
    message.nack();
  }
});

subscription.on('error', (error) => {
  logger.error('❌ Error en subscription:', error);
});

logger.info(`✅ Subscriber del motor iniciado correctamente`);