// engine/analysis-formatter.js

import logger from "../utils/logger.js";

/**
 * Extrae parámetros de URL query string Y POST body
 */
function extractAllParams(urlString, method, postData) {
  const params = [];

  // 1️⃣ Parsear query params de la URL
  try {
    const url = new URL(urlString);
    for (const [key, value] of url.searchParams.entries()) {
      params.push({ 
        parameter: key, 
        value: value,
        source: 'query'
      });
    }
  } catch (error) {
    logger.info(`⚠️ Error parseando URL: ${urlString}`);
  }

  // 2️⃣ Parsear POST body si existe
  if (method === 'POST' && postData) {
    try {
      // Intentar JSON
      const json = JSON.parse(postData);
      for (const [key, value] of Object.entries(json)) {
        params.push({ 
          parameter: key, 
          value: typeof value === 'object' ? JSON.stringify(value) : String(value),
          source: 'post_json'
        });
      }
    } catch {
      // Intentar form-data (key=value&key2=value2)
      try {
        const pairs = postData.split('&');
        for (const pair of pairs) {
          const [key, value] = pair.split('=');
          if (key) {
            params.push({ 
              parameter: decodeURIComponent(key), 
              value: value ? decodeURIComponent(value) : '',
              source: 'post_form'
            });
          }
        }
      } catch (formError) {
        // Si no se puede parsear, guardar el POST body completo
        params.push({
          parameter: '_raw_post_body',
          value: postData.substring(0, 5000), // Limitar a 5KB
          source: 'post_raw'
        });
      }
    }
  }

  return params;
}

/**
 * Formatea resultados del scraper para inserción en BD
 */
export function formatAnalysisResults(scraping_cfg_id, run_id, url_id, analysisResult) {
  const rows = [];

  try {
    // ✅ Si hubo error, registrar el error
    if (!analysisResult.success) {
      rows.push({
        scraping_cfg_id,
        run_id,
        url_id,
        request_id: 0,
        provider_id: null,
        provider_name: null,
        parameter: '_error',
        value: JSON.stringify({
          error: analysisResult.error,
          errorType: analysisResult.errorType,
          statusCode: analysisResult.statusCode,
          finalUrl: analysisResult.finalUrl
        })
      });
      return rows;
    }

    const requests = analysisResult.requests || [];

    // ✅ Si hubo redirects, registrarlos
    if (analysisResult.redirectChain && analysisResult.redirectChain.length > 0) {
      rows.push({
        scraping_cfg_id,
        run_id,
        url_id,
        request_id: -1, // ID especial para metadata
        provider_id: null,
        provider_name: null,
        parameter: '_redirects',
        value: JSON.stringify(analysisResult.redirectChain)
      });
    }

    // ✅ Registrar status code
    rows.push({
      scraping_cfg_id,
      run_id,
      url_id,
      request_id: -1,
      provider_id: null,
      provider_name: null,
      parameter: '_status_code',
      value: String(analysisResult.statusCode)
    });

    // ✅ Registrar URL final (puede diferir de la original)
    rows.push({
      scraping_cfg_id,
      run_id,
      url_id,
      request_id: -1,
      provider_id: null,
      provider_name: null,
      parameter: '_final_url',
      value: analysisResult.finalUrl
    });

    let requestCounter = 1; // ✅ Empezar en 1 (0 es para errores, -1 es metadata)

    // ✅ Procesar cada request capturada
    for (const req of requests) {
      const currentRequestId = requestCounter++; // ✅ Incrementar UNA SOLA VEZ

      const params = extractAllParams(req.url, req.method, req.postData);

      // Si no hay parámetros → insertar 1 fila con URL completa
      if (params.length === 0) {
        rows.push({
          scraping_cfg_id,
          run_id,
          url_id,
          request_id: currentRequestId,
          provider_id: req.provider_id,
          provider_name: req.provider_name,
          parameter: '_full_url',
          value: req.url.substring(0, 5000) // ✅ Limitar longitud
        });
        continue;
      }

      // ✅ Insertar 1 fila por cada parámetro (TODOS con el mismo request_id)
      for (const p of params) {
        rows.push({
          scraping_cfg_id,
          run_id,
          url_id,
          request_id: currentRequestId,
          provider_id: req.provider_id,
          provider_name: req.provider_name,
          parameter: p.parameter,
          value: p.value ? String(p.value).substring(0, 5000) : null // ✅ Limitar y convertir a string
        });
      }

      // ✅ Registrar método HTTP como metadata
      rows.push({
        scraping_cfg_id,
        run_id,
        url_id,
        request_id: currentRequestId,
        provider_id: req.provider_id,
        provider_name: req.provider_name,
        parameter: '_method',
        value: req.method
      });

      // ✅ Registrar timestamp
      rows.push({
        scraping_cfg_id,
        run_id,
        url_id,
        request_id: currentRequestId,
        provider_id: req.provider_id,
        provider_name: req.provider_name,
        parameter: '_timestamp',
        value: String(req.timestamp)
      });
    }

  } catch (error) {
    logger.error(`❌ Error formateando resultados:`, error);
    
    // ✅ En caso de error crítico, devolver fila de error
    rows.push({
      scraping_cfg_id,
      run_id,
      url_id,
      request_id: 0,
      provider_id: null,
      provider_name: null,
      parameter: '_formatting_error',
      value: error.message
    });
  }

  return rows;
}