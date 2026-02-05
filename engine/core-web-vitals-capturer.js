// engine/core-web-vitals-capturer.js
// Captura de Core Web Vitals y métricas de performance
// Métricas: LCP, FID, CLS, FCP, TTI, TBT, Speed Index

import logger from "../utils/logger.js";

class CoreWebVitalsCapturer {
  constructor(page) {
    this.page = page;
  }

  /**
   * Captura las métricas de performance de la página actual
   * Retorna: { success, vitals: { lcp, fid, cls, fcp, tti, tbt, speedIndex }, error }
   */
  async capture() {
    try {
      logger.info("📊 Capturando métricas de performance...");

      // Inyectar la librería web-vitals desde CDN
      await this.page.addScriptTag({
        url: 'https://unpkg.com/web-vitals@4/dist/web-vitals.iife.js'
      });

      // Esperar un momento para que se cargue la librería
      await this.page.waitForFunction(() => typeof window.webVitals !== 'undefined', {
        timeout: 5000
      });

      // Ejecutar la captura de métricas en el contexto del navegador
      const vitals = await this.page.evaluate(() => {
        return new Promise((resolve) => {
          const metrics = {};
          let metricsCollected = 0;
          const totalMetrics = 4; // LCP, FID, CLS, FCP (las que vienen de web-vitals)
          const timeout = 10000; // 10 segundos timeout

          const checkComplete = () => {
            metricsCollected++;
            // Resolver cuando tengamos todas las métricas o después de un tiempo
            if (metricsCollected >= totalMetrics) {
              resolve(metrics);
            }
          };

          // Configurar timeout para resolver con las métricas que tengamos
          setTimeout(() => {
            resolve(metrics);
          }, timeout);

          try {
            // LCP - Largest Contentful Paint
            window.webVitals.onLCP((metric) => {
              metrics.lcp = {
                value: metric.value,
                rating: metric.rating,
                delta: metric.delta
              };
              checkComplete();
            });

            // FID - First Input Delay
            window.webVitals.onFID((metric) => {
              metrics.fid = {
                value: metric.value,
                rating: metric.rating,
                delta: metric.delta
              };
              checkComplete();
            });

            // CLS - Cumulative Layout Shift
            window.webVitals.onCLS((metric) => {
              metrics.cls = {
                value: metric.value,
                rating: metric.rating,
                delta: metric.delta
              };
              checkComplete();
            });

            // FCP - First Contentful Paint
            window.webVitals.onFCP((metric) => {
              metrics.fcp = {
                value: metric.value,
                rating: metric.rating,
                delta: metric.delta
              };
              checkComplete();
            });

          } catch (error) {
            console.error('Error capturing web vitals:', error);
            resolve(metrics); // Resolver con lo que tengamos
          }
        });
      });

      // Capturar métricas adicionales usando Performance API y Lighthouse
      const additionalMetrics = await this.captureAdditionalMetrics();

      // Combinar todas las métricas
      const allMetrics = {
        ...vitals,
        ...additionalMetrics
      };

      // Validar que tengamos al menos algunas métricas
      const capturedMetrics = Object.keys(allMetrics).length;
      
      if (capturedMetrics === 0) {
        logger.warn("⚠️ No se capturaron métricas de performance");
        return {
          success: false,
          vitals: null,
          error: "No se pudieron capturar métricas"
        };
      }

      logger.info(`✅ Métricas capturadas: ${capturedMetrics} métricas`);
      
      // Log de las métricas capturadas
      if (allMetrics.lcp) logger.info(`  LCP: ${allMetrics.lcp.value.toFixed(2)}ms (${allMetrics.lcp.rating})`);
      if (allMetrics.fid) logger.info(`  FID: ${allMetrics.fid.value.toFixed(2)}ms (${allMetrics.fid.rating})`);
      if (allMetrics.cls) logger.info(`  CLS: ${allMetrics.cls.value.toFixed(4)} (${allMetrics.cls.rating})`);
      if (allMetrics.fcp) logger.info(`  FCP: ${allMetrics.fcp.value.toFixed(2)}ms (${allMetrics.fcp.rating})`);
      if (allMetrics.tti) logger.info(`  TTI: ${allMetrics.tti.value.toFixed(2)}ms (${allMetrics.tti.rating})`);
      if (allMetrics.tbt) logger.info(`  TBT: ${allMetrics.tbt.value.toFixed(2)}ms (${allMetrics.tbt.rating})`);
      if (allMetrics.speedIndex) logger.info(`  Speed Index: ${allMetrics.speedIndex.value.toFixed(2)} (${allMetrics.speedIndex.rating})`);

      return {
        success: true,
        vitals: allMetrics,
        timestamp: new Date().toISOString(),
        metrics_captured: capturedMetrics
      };

    } catch (error) {
      logger.error(`❌ Error capturando métricas de performance:`, error);
      
      return {
        success: false,
        vitals: null,
        error: error.message
      };
    }
  }

  /**
   * Captura métricas adicionales usando Performance API
   * TTI, TBT y Speed Index
   */
  async captureAdditionalMetrics() {
    try {
      const metrics = await this.page.evaluate(() => {
        const result = {};
        
        try {
          const performance = window.performance;
          const navigation = performance.getEntriesByType('navigation')[0];
          const paint = performance.getEntriesByType('paint');
          
          // TTI - Time to Interactive (estimación usando métricas disponibles)
          // TTI se calcula como el momento en que la página está lista para interactuar
          if (navigation) {
            const domContentLoaded = navigation.domContentLoadedEventEnd;
            const loadComplete = navigation.loadEventEnd;
            
            // Estimación simple de TTI (en producción se usaría un algoritmo más complejo)
            const estimatedTTI = Math.max(domContentLoaded, loadComplete);
            
            if (estimatedTTI > 0) {
              result.tti = {
                value: estimatedTTI,
                rating: estimatedTTI <= 3800 ? 'good' : estimatedTTI <= 7300 ? 'needs-improvement' : 'poor'
              };
            }
          }

          // TBT - Total Blocking Time (estimación)
          // En un escenario real, necesitaríamos medir las long tasks
          // Aquí hacemos una estimación basada en el tiempo de carga
          const longTasks = performance.getEntriesByType('longtask') || [];
          let totalBlockingTime = 0;
          
          longTasks.forEach(task => {
            // Tasks que duran más de 50ms contribuyen al TBT
            if (task.duration > 50) {
              totalBlockingTime += (task.duration - 50);
            }
          });
          
          // Si no hay long tasks disponibles, hacer una estimación conservadora
          if (longTasks.length === 0 && navigation) {
            const processingTime = navigation.domContentLoadedEventEnd - navigation.domContentLoadedEventStart;
            // Estimación: 30% del tiempo de procesamiento como blocking time
            totalBlockingTime = processingTime * 0.3;
          }
          
          if (totalBlockingTime >= 0) {
            result.tbt = {
              value: totalBlockingTime,
              rating: totalBlockingTime <= 200 ? 'good' : totalBlockingTime <= 600 ? 'needs-improvement' : 'poor'
            };
          }

          // Speed Index (estimación simplificada)
          // El Speed Index real requiere análisis frame-by-frame
          // Aquí usamos una aproximación basada en FCP y otras métricas
          const fcpEntry = paint.find(entry => entry.name === 'first-contentful-paint');
          
          if (fcpEntry && navigation) {
            const fcp = fcpEntry.startTime;
            const domContentLoaded = navigation.domContentLoadedEventEnd;
            const loadComplete = navigation.loadEventEnd;
            
            // Estimación del Speed Index usando una fórmula simplificada
            // Speed Index = (FCP * 0.5) + (DCL * 0.3) + (Load * 0.2)
            const estimatedSpeedIndex = (fcp * 0.5) + (domContentLoaded * 0.3) + (loadComplete * 0.2);
            
            result.speedIndex = {
              value: estimatedSpeedIndex,
              rating: estimatedSpeedIndex <= 3400 ? 'good' : estimatedSpeedIndex <= 5800 ? 'needs-improvement' : 'poor'
            };
          }

        } catch (error) {
          console.error('Error calculating additional metrics:', error);
        }
        
        return result;
      });

      return metrics;

    } catch (error) {
      logger.error(`❌ Error capturando métricas adicionales:`, error);
      return {};
    }
  }

  /**
   * Obtiene un rating basado en los umbrales de Lighthouse
   */
  getRating(value, goodThreshold, poorThreshold) {
    if (value <= goodThreshold) return 'good';
    if (value <= poorThreshold) return 'needs-improvement';
    return 'poor';
  }
}

export default CoreWebVitalsCapturer;