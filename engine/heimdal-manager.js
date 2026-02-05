// engine/heimdal-manager.js

import BrowserManager from "./browser-manager.js";
import NetworkListener from "./network-listener.js";
import CMPDetector from "./cmp-detector.js";
import DatalayerCapturer from "./datalayer-capturer.js";
import CoreWebVitalsCapturer from "./core-web-vitals-capturer.js";
import logger from "../utils/logger.js";
import { browserSemaphore } from "../utils/semaphore.js";

class HeimdalMotor {
  constructor(providerConfig) {
    this.browserManager = new BrowserManager();
    this.providerConfig = providerConfig || [];
  }

  async analyze(url, options = {}) {
    // Adquirir slot del semáforo antes de crear el browser
    await browserSemaphore.acquire();
    
    let browser = null;
    let page = null;
    const startTime = Date.now();
    
    try {
      const networkListener = new NetworkListener(this.providerConfig);

      browser = await this.browserManager.launch(url);
      page = await this.browserManager.newPage(browser);

      // Attach listener ANTES de navegar
      networkListener.attach(page, url);

      // Navegar con manejo robusto
      const navigationResult = await this.browserManager.navigate(page, url);
      
      // Si la navegación falló completamente, devolver error estructurado
      if (!navigationResult.success) {
        return {
          success: false,
          error: navigationResult.error,
          errorType: navigationResult.errorType,
          finalUrl: navigationResult.finalUrl || url,
          statusCode: navigationResult.statusCode,
          requests: [],
          datalayer: null,
          coreWebVitals: null
        };
      }

      // Detectar y aceptar CMP
      try {
        const cmp = new CMPDetector(page);
        await cmp.accept();
      } catch (cmpError) {
        logger.warn(`Error en CMP (no crítico):`, cmpError.message);
      }

      // Media pixels (Facebook, LinkedIn, TikTok, etc.) suelen tardar 2-5 segundos
      await this.waitForNetworkIdle(page, 15000, 2000);
      
      // Espera adicional fija para pixels que se cargan muy tarde
      await new Promise(resolve => setTimeout(resolve, 3000));

      // Capturar datalayer si está habilitado
      let datalayerResult = null;
      if (options.datalayer && options.datalayer_name) {
        try {
          const capturer = new DatalayerCapturer(page, options.datalayer_name);
          datalayerResult = await capturer.capture();
        } catch (datalayerError) {
          logger.error(`Error capturando datalayer:`, datalayerError);
          datalayerResult = {
            success: false,
            datalayer_name: options.datalayer_name,
            error: datalayerError.message
          };
        }
      }

      // Capturar Core Web Vitals si está habilitado
      let coreWebVitalsResult = null;
      if (options.coreWebVitals) {
        try {
          const cwvCapturer = new CoreWebVitalsCapturer(page);
          coreWebVitalsResult = await cwvCapturer.capture();
        } catch (cwvError) {
          logger.error(`Error capturando Core Web Vitals:`, cwvError);
          coreWebVitalsResult = {
            success: false,
            error: cwvError.message
          };
        }
      }

      const results = networkListener.getResults();

      const duration = Date.now() - startTime;

      return {
        success: true,
        finalUrl: navigationResult.finalUrl || url,
        statusCode: navigationResult.statusCode,
        redirectChain: navigationResult.redirectChain || [],
        requests: results[Object.keys(results)[0]] || [],
        datalayer: datalayerResult,
        coreWebVitals: coreWebVitalsResult
      };

    } catch (error) {
      logger.error(`Error crítico en analyze():`, error);
      
      return {
        success: false,
        error: error.message,
        errorType: 'UNKNOWN_ERROR',
        finalUrl: url,
        requests: [],
        datalayer: null,
        coreWebVitals: null
      };
      
    } finally {
      // SIEMPRE cerrar browser y liberar semáforo
      try {
        if (page) {
          await page.close();
        }
        if (browser) {
          await browser.close();
          logger.info('Browser cerrado');
        }
        
        // Dar tiempo al OS para liberar recursos antes de liberar el semáforo
        await new Promise(resolve => setTimeout(resolve, 500));
        
      } catch (closeError) {
        logger.warn(`Error cerrando browser:`, closeError.message);
      } finally {
        // Liberar slot del semáforo
        browserSemaphore.release();
      }
    }
  }

  async waitForNetworkIdle(page, maxWait = 5000, idleTime = 500) {
    let lastRequestTime = Date.now();
    
    const requestListener = () => {
      lastRequestTime = Date.now();
    };
    
    page.on('request', requestListener);
    
    const startTime = Date.now();
    
    while (Date.now() - startTime < maxWait) {
      if (Date.now() - lastRequestTime >= idleTime) {
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    
    page.off('request', requestListener);
    
    const elapsed = Date.now() - startTime;
  }

  // Método scrollPage mantenido por si se necesita en el futuro
  async scrollPage(page) {
    
    await page.evaluate(async () => {
      await new Promise((resolve) => {
        let totalHeight = 0;
        const distance = 100;
        
        const timer = setInterval(() => {
          const scrollHeight = document.body.scrollHeight;
          window.scrollBy(0, distance);
          totalHeight += distance;

          if (totalHeight >= scrollHeight) {
            clearInterval(timer);
            resolve();
          }
        }, 100);
      });
    });
  }
}

export default HeimdalMotor;