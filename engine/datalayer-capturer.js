// engine/datalayer-capturer.js

import logger from "../utils/logger.js";

/**
 * Módulo para capturar datalayers desde el navegador
 * Soporta múltiples formatos: arrays, objetos, y estructuras anidadas
 */
class DatalayerCapturer {
  constructor(page, datalayerName) {
    this.page = page;
    this.datalayerName = datalayerName;
  }

  /**
   * Captura el datalayer completo desde window[datalayerName]
   */
  async capture() {
    logger.info(`📊 Capturando datalayer: ${this.datalayerName}`);

    try {
      const result = await this.page.evaluate((dlName) => {
        // Verificar si existe el objeto
        if (typeof window[dlName] === 'undefined') {
          return {
            exists: false,
            type: null,
            data: null,
            error: `window.${dlName} no está definido`
          };
        }

        const datalayer = window[dlName];
        const type = Array.isArray(datalayer) ? 'array' : typeof datalayer;

        // Función helper para serializar objetos complejos
        const serialize = (obj, maxDepth = 10, currentDepth = 0) => {
          if (currentDepth > maxDepth) return '[Max Depth Reached]';
          
          if (obj === null) return null;
          if (obj === undefined) return undefined;
          
          // Tipos primitivos
          if (typeof obj !== 'object') return obj;
          
          // Funciones
          if (typeof obj === 'function') return '[Function]';
          
          // Dates
          if (obj instanceof Date) return obj.toISOString();
          
          // Arrays
          if (Array.isArray(obj)) {
            return obj.map(item => serialize(item, maxDepth, currentDepth + 1));
          }
          
          // Objects
          const serialized = {};
          for (const key in obj) {
            if (obj.hasOwnProperty(key)) {
              try {
                serialized[key] = serialize(obj[key], maxDepth, currentDepth + 1);
              } catch (e) {
                serialized[key] = '[Serialization Error]';
              }
            }
          }
          return serialized;
        };

        return {
          exists: true,
          type: type,
          length: Array.isArray(datalayer) ? datalayer.length : null,
          data: serialize(datalayer),
          capturedAt: new Date().toISOString()
        };

      }, this.datalayerName);

      if (!result.exists) {
        logger.warn(`⚠️ Datalayer ${this.datalayerName} no encontrado: ${result.error}`);
        return {
          success: false,
          datalayer_name: this.datalayerName,
          error: result.error
        };
      }

      logger.info(`✅ Datalayer capturado: ${result.type}, ${result.length !== null ? `${result.length} items` : 'objeto'}`);

      return {
        success: true,
        datalayer_name: this.datalayerName,
        datalayer_type: result.type,
        datalayer_length: result.length,
        datalayer_data: result.data,
        captured_at: result.capturedAt
      };

    } catch (error) {
      logger.error(`❌ Error capturando datalayer ${this.datalayerName}:`, error);
      return {
        success: false,
        datalayer_name: this.datalayerName,
        error: error.message
      };
    }
  }

  /**
   * Captura el datalayer en múltiples momentos (útil para SPAs)
   */
  async captureOverTime(intervals = [0, 1000, 3000, 5000]) {
    logger.info(`📊 Capturando datalayer ${this.datalayerName} en ${intervals.length} momentos`);

    const snapshots = [];

    for (const delay of intervals) {
      if (delay > 0) {
        await new Promise(resolve => setTimeout(resolve, delay));
      }

      const snapshot = await this.capture();
      snapshots.push({
        ...snapshot,
        delay_ms: delay
      });

      logger.info(`📸 Snapshot capturado después de ${delay}ms`);
    }

    return snapshots;
  }

  /**
   * Captura eventos específicos del datalayer (solo para arrays tipo GTM)
   */
  async captureEvents(eventNames = []) {
    logger.info(`📊 Filtrando eventos del datalayer: ${eventNames.join(', ')}`);

    try {
      const fullCapture = await this.capture();

      if (!fullCapture.success || fullCapture.datalayer_type !== 'array') {
        return fullCapture;
      }

      // Filtrar eventos si se especificaron
      let filteredData = fullCapture.datalayer_data;

      if (eventNames.length > 0) {
        filteredData = fullCapture.datalayer_data.filter(item => {
          return item && item.event && eventNames.includes(item.event);
        });

        logger.info(`✅ ${filteredData.length} eventos encontrados de ${eventNames.join(', ')}`);
      }

      return {
        ...fullCapture,
        datalayer_data: filteredData,
        filtered_by: eventNames.length > 0 ? eventNames : null
      };

    } catch (error) {
      logger.error(`❌ Error capturando eventos del datalayer:`, error);
      return {
        success: false,
        datalayer_name: this.datalayerName,
        error: error.message
      };
    }
  }

  /**
   * Monitorea cambios en el datalayer (útil para debugging)
   */
  async monitorChanges(durationMs = 5000) {
    logger.info(`🔍 Monitoreando cambios en ${this.datalayerName} durante ${durationMs}ms`);

    try {
      await this.page.evaluate((dlName, duration) => {
        return new Promise((resolve) => {
          const changes = [];
          const startLength = window[dlName]?.length || 0;

          // Si es array, monitorear push
          if (Array.isArray(window[dlName])) {
            const originalPush = window[dlName].push;
            window[dlName].push = function(...args) {
              changes.push({
                timestamp: Date.now(),
                action: 'push',
                data: args
              });
              return originalPush.apply(this, args);
            };
          }

          // Timer para resolver
          setTimeout(() => {
            resolve({
              startLength,
              endLength: window[dlName]?.length || 0,
              changes
            });
          }, duration);
        });
      }, this.datalayerName, durationMs);

      logger.info(`✅ Monitoreo completado`);

    } catch (error) {
      logger.error(`❌ Error monitoreando datalayer:`, error);
    }
  }

  /**
   * Captura múltiples datalayers a la vez
   */
  static async captureMultiple(page, datalayerNames = []) {
    logger.info(`📊 Capturando ${datalayerNames.length} datalayers: ${datalayerNames.join(', ')}`);

    const results = {};

    for (const name of datalayerNames) {
      const capturer = new DatalayerCapturer(page, name);
      results[name] = await capturer.capture();
    }

    return results;
  }

  /**
   * Detecta automáticamente datalayers comunes
   */
  static async detectCommonDatalayers(page) {
    logger.info(`🔍 Detectando datalayers conocidos...`);

    const commonNames = [
      'dataLayer',      // Google Tag Manager
      'utag_data',      // Tealium
      'digitalData',    // Adobe / W3C
      '_satellite',     // Adobe Launch
      's',              // Adobe Analytics (legacy)
      'analytics',      // Custom común
      'gtmDataLayer',   // Custom GTM
      'TC_VARS'         // TagCommander
    ];

    const detected = [];

    for (const name of commonNames) {
      const capturer = new DatalayerCapturer(page, name);
      const result = await capturer.capture();
      
      if (result.success) {
        detected.push({
          name,
          type: result.datalayer_type,
          length: result.datalayer_length
        });
      }
    }

    logger.info(`✅ Detectados ${detected.length} datalayers:`, detected.map(d => d.name).join(', '));

    return detected;
  }
}

export default DatalayerCapturer;