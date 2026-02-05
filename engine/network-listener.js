// engine/network-listener.js

import logger from "../utils/logger.js";

export default class NetworkListener {
  constructor(providerConfig = []) {
    this.providerConfig = providerConfig.map(p => {
      try {
        // Limpiar pattern de forma más robusta
        let cleanPattern = p.provider_pattern;
        
        // Eliminar barras / al inicio y final si existen
        if (cleanPattern.startsWith('/') && cleanPattern.endsWith('/')) {
          cleanPattern = cleanPattern.slice(1, -1);
        }
        
        // Elominar flags al final (ej: /i, /g, /gi) 
        cleanPattern = cleanPattern.replace(/\/[gimuy]*$/, '');
        
        // Crear regex con flag case-insensitive
        const regex = new RegExp(cleanPattern, "i");
        
        return {
          ...p,
          regex: regex,
          cleanPattern: cleanPattern // Para debugging
        };
      } catch (error) {
        logger.error(`Error compilando regex para provider ${p.provider_id} (${p.provider_name}):`, {
          pattern: p.provider_pattern,
          error: error.message
        });
        return null;
      }
    }).filter(Boolean); // Eliminar providers con regex inválidas

    this.results = {}; 
    this.requestCount = 0; // Para debugging
  }

  normalize(url) {
    try {
      const u = new URL(url);
      return `${u.protocol}//${u.hostname}${u.pathname.endsWith("/") ? u.pathname : u.pathname + "/"}`;
    } catch {
      return url;
    }
  }

  attach(page, scrapedUrl) {
    const normalizedUrl = this.normalize(scrapedUrl);
    if (!this.results[normalizedUrl]) this.results[normalizedUrl] = [];

    const seen = new Set();

    page.on("request", (req) => {
      try {
        const reqUrl = req.url();
        const method = req.method();
        
        this.requestCount++; // Contar todas las requests

        for (const provider of this.providerConfig) {
          try {
            if (provider.regex.test(reqUrl)) {
              const key = `${provider.provider_id}|${reqUrl}`;
              
              // Evitar duplicados
              if (seen.has(key)) return;
              seen.add(key);

              // Capturar POST data y headers
              let postData = null;
              let headers = null;

              try {
                postData = req.postData();
                headers = req.headers();
              } catch (e) {
                // No es crítico, algunas requests no tienen postData
              }

              this.results[normalizedUrl].push({
                provider_id: provider.provider_id,
                provider_name: provider.provider_name,
                url: reqUrl,
                method: method,
                postData: postData,
                headers: headers,
                timestamp: Date.now()
              });

              break; // Un provider por request
            }
          } catch (testError) {
            // Si falla el test de regex, continuar con siguiente provider
            logger.warn(`Error testing regex para ${provider.provider_name}: ${testError.message}`);
          }
        }
      } catch (error) {
        logger.error(`Error procesando request:`, error);
      }
    });

    page.on("close", () => {
    });
  }

  getResults() {
    return this.results;
  }
}