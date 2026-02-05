// engine/datalayer-formatter.js

import logger from "../utils/logger.js";

/**
 * Detecta el tipo de datalayer basado en su nombre Y estructura
 */
function detectDatalayerType(datalayerName, structureType, datalayerData) {
  const name = datalayerName.toLowerCase();
  
  // 1️⃣ Primero intentar por nombre conocido
  if (name === 'datalayer') return 'gtm';
  if (name === 'digitaldata') return 'adobe';
  if (name === 'utag_data' || name === 'utagdata') return 'tealium';
  if (name === '_satellite') return 'adobe';
  if (name === 'tc_vars' || name === 'tcvars') return 'tagcommander';
  
  // 2️⃣ Si no es un nombre conocido, inferir por estructura
  if (structureType === 'array' && Array.isArray(datalayerData)) {
    // Si es array y tiene eventos, probablemente sea tipo GTM
    const hasEvents = datalayerData.some(item => 
      item && typeof item === 'object' && 'event' in item
    );
    if (hasEvents) return 'gtm';
  }
  
  if (structureType === 'object' && datalayerData) {
    // Si tiene estructura W3C (page.pageInfo.*, user[0].profile), es Adobe
    if (datalayerData.page?.pageInfo || datalayerData.user?.[0]?.profile) {
      return 'adobe';
    }
    
    // Si tiene variables planas con underscore (page_name, user_id), es tipo Tealium
    const keys = Object.keys(datalayerData);
    const hasUnderscoreKeys = keys.some(key => key.includes('_'));
    const hasPageOrUserKeys = keys.some(key => 
      key.startsWith('page_') || key.startsWith('user_') || key.startsWith('product_')
    );
    
    if (hasUnderscoreKeys && hasPageOrUserKeys) {
      return 'tealium';
    }
  }
  
  // 3️⃣ Por defecto, marcar como custom
  return 'custom';
}

/**
 * Detecta la categoría de una variable según su key_path
 */
function detectCategory(keyPath) {
  const path = keyPath.toLowerCase();
  
  // Event (nombre del evento)
  if (path === 'event') return 'event';
  
  // Page
  if (path.includes('page')) return 'page';
  
  // User
  if (path.includes('user') || path.includes('customer') || path.includes('visitor') || path.includes('profile')) {
    return 'user';
  }
  
  // Product
  if (path.includes('product') || path.includes('item')) {
    return 'product';
  }
  
  // Transaction/Order
  if (path.includes('transaction') || path.includes('order') || path.includes('purchase')) {
    return 'transaction';
  }
  
  // Ecommerce general
  if (path.includes('ecommerce') || path.includes('cart')) {
    return 'ecommerce';
  }
  
  // Custom por defecto
  return 'custom';
}

/**
 * Extrae el nombre del evento si existe
 */
function extractEventName(item, itemIndex) {
  if (!item || typeof item !== 'object') return null;
  
  // GTM style
  if (item.event) return item.event;
  
  // Adobe style (puede tener eventType, eventName, etc.)
  if (item.eventType) return item.eventType;
  if (item.eventName) return item.eventName;
  
  return null;
}

/**
 * Formatea los datos del datalayer para inserción en BD (UNIFICADO)
 */
export function formatDatalayerResults(scraping_cfg_id, run_id, url_id, datalayerResult) {
  const rows = [];

  try {
    // ✅ Si no se capturó datalayer o falló, registrar el error
    if (!datalayerResult || !datalayerResult.success) {
      rows.push({
        scraping_cfg_id,
        run_id,
        url_id,
        datalayer_name: datalayerResult?.datalayer_name || null,
        datalayer_type: 'error',
        event_index: null,
        event_name: null,
        category: 'error',
        key_path: '_error',
        value: datalayerResult?.error || 'Datalayer no capturado',
        data_type: 'error',
        captured_at: new Date().toISOString()
      });
      return rows;
    }

    // ✅ Extraer campos del resultado (viene de datalayer-capturer.js)
    const { datalayer_name, datalayer_type: structureType, datalayer_data, captured_at } = datalayerResult;
    
    // ✅ DEBUG: Ver qué estamos recibiendo
    logger.info(`🔍 DEBUG - structureType: ${structureType}`);
    logger.info(`🔍 DEBUG - typeof datalayer_data: ${typeof datalayer_data}`);
    logger.info(`🔍 DEBUG - Array.isArray(datalayer_data): ${Array.isArray(datalayer_data)}`);
    logger.info(`🔍 DEBUG - datalayer_data es null: ${datalayer_data === null}`);
    
    // ✅ Detectar tipo de plataforma (gtm, tealium, adobe, custom)
    const platformType = detectDatalayerType(datalayer_name, structureType, datalayer_data);
    
    logger.info(`🔍 Datalayer "${datalayer_name}" | Estructura: ${structureType} | Plataforma: ${platformType}`);

    // ✅ Si el datalayer es un array (como GTM dataLayer)
    if (structureType === 'array' && Array.isArray(datalayer_data)) {
      
      datalayer_data.forEach((item, index) => {
        const eventName = extractEventName(item, index);
        
        // Cada item del array se guarda con su índice
        flattenObject(item, '', (keyPath, value, dataType) => {
          rows.push({
            scraping_cfg_id,
            run_id,
            url_id,
            datalayer_name,
            datalayer_type: platformType,  // gtm, tealium, adobe, custom
            event_index: index,
            event_name: eventName,
            category: detectCategory(keyPath),
            key_path: keyPath || '_root',
            value: serializeValue(value),
            data_type: dataType,
            captured_at
          });
        });
      });

    } 
    // ✅ Si el datalayer es un objeto (como utag_data de Tealium o digitalData de Adobe)
    else if (structureType === 'object' && typeof datalayer_data === 'object') {
      
      flattenObject(datalayer_data, '', (keyPath, value, dataType) => {
        rows.push({
          scraping_cfg_id,
          run_id,
          url_id,
          datalayer_name,
          datalayer_type: platformType,  // gtm, tealium, adobe, custom
          event_index: null, // Los objetos no tienen índice
          event_name: null, // Los objetos no tienen evento
          category: detectCategory(keyPath),
          key_path: keyPath || '_root',
          value: serializeValue(value),
          data_type: dataType,
          captured_at
        });
      });

    }
    // ✅ Otros tipos (primitivos) - raro pero posible
    else {
      rows.push({
        scraping_cfg_id,
        run_id,
        url_id,
        datalayer_name,
        datalayer_type: platformType,
        event_index: null,
        event_name: null,
        category: 'custom',
        key_path: '_value',
        value: serializeValue(datalayer_data),
        data_type: structureType,
        captured_at
      });
    }

    logger.info(`✅ Datalayer formateado: ${rows.length} fila(s) generadas, plataforma: ${platformType}`);
    
    // Log de categorías detectadas
    const categoryCounts = {};
    rows.forEach(row => {
      categoryCounts[row.category] = (categoryCounts[row.category] || 0) + 1;
    });
    logger.info(`📊 Categorías detectadas:`, categoryCounts);

  } catch (error) {
    logger.error(`❌ Error formateando datalayer:`, error);
    
    rows.push({
      scraping_cfg_id,
      run_id,
      url_id,
      datalayer_name: datalayerResult?.datalayer_name || null,
      datalayer_type: 'error',
      event_index: null,
      event_name: null,
      category: 'error',
      key_path: '_formatting_error',
      value: error.message,
      data_type: 'error',
      captured_at: new Date().toISOString()
    });
  }

  return rows;
}

/**
 * Aplana un objeto en key paths (ej: "user.name", "products[0].id")
 */
function flattenObject(obj, prefix = '', callback) {
  if (obj === null || obj === undefined) {
    callback(prefix, obj, 'null');
    return;
  }

  const type = Array.isArray(obj) ? 'array' : typeof obj;

  // Tipos primitivos
  if (type !== 'object' && type !== 'array') {
    callback(prefix, obj, type);
    return;
  }

  // Arrays
  if (Array.isArray(obj)) {
    if (obj.length === 0) {
      callback(prefix, '[]', 'array');
      return;
    }

    obj.forEach((item, index) => {
      const newPrefix = prefix ? `${prefix}[${index}]` : `[${index}]`;
      flattenObject(item, newPrefix, callback);
    });
    return;
  }

  // Objetos
  const keys = Object.keys(obj);
  
  if (keys.length === 0) {
    callback(prefix, '{}', 'object');
    return;
  }

  keys.forEach(key => {
    const newPrefix = prefix ? `${prefix}.${key}` : key;
    flattenObject(obj[key], newPrefix, callback);
  });
}

/**
 * Serializa valores para almacenamiento en BD
 */
function serializeValue(value) {
  if (value === null) return null;
  if (value === undefined) return 'undefined';
  
  const type = typeof value;
  
  // Primitivos
  if (type === 'string' || type === 'number' || type === 'boolean') {
    return String(value).substring(0, 5000); // Limitar a 5KB
  }

  // Objetos y arrays (ya deberían estar aplanados, pero por si acaso)
  if (type === 'object') {
    return JSON.stringify(value).substring(0, 5000);
  }

  return String(value).substring(0, 5000);
}