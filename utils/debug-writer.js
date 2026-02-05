// utils/debug-writer.js
// Módulo temporal para debugging - escribir resultados a archivos

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Crear carpeta de debug si no existe
const DEBUG_DIR = path.join(__dirname, '../debug-output');
if (!fs.existsSync(DEBUG_DIR)) {
  fs.mkdirSync(DEBUG_DIR, { recursive: true });
}

/**
 * Escribe el resultado del análisis completo
 */
export function writeAnalysisResult(url_id, url, analysisResult) {
  const filename = `analysis_url${url_id}_${Date.now()}.json`;
  const filepath = path.join(DEBUG_DIR, filename);
  
  const output = {
    url_id,
    url,
    timestamp: new Date().toISOString(),
    analysis: analysisResult
  };
  
  fs.writeFileSync(filepath, JSON.stringify(output, null, 2));
  console.log(`📝 Análisis guardado en: ${filename}`);
  
  return filepath;
}

/**
 * Escribe las filas formateadas para BD (tracking requests)
 */
export function writeFormattedRows(url_id, url, rows) {
  const filename = `formatted_requests_url${url_id}_${Date.now()}.json`;
  const filepath = path.join(DEBUG_DIR, filename);
  
  const output = {
    url_id,
    url,
    timestamp: new Date().toISOString(),
    total_rows: rows.length,
    rows
  };
  
  fs.writeFileSync(filepath, JSON.stringify(output, null, 2));
  console.log(`📝 Requests formateadas guardadas en: ${filename}`);
  
  return filepath;
}

/**
 * Escribe las filas de datalayer formateadas para BD
 */
export function writeDatalayerRows(url_id, url, datalayerRows) {
  const filename = `formatted_datalayer_url${url_id}_${Date.now()}.json`;
  const filepath = path.join(DEBUG_DIR, filename);
  
  // Agrupar por categoría para mejor visualización
  const byCategory = {};
  datalayerRows.forEach(row => {
    if (!byCategory[row.category]) {
      byCategory[row.category] = [];
    }
    byCategory[row.category].push(row);
  });
  
  const output = {
    url_id,
    url,
    timestamp: new Date().toISOString(),
    datalayer_name: datalayerRows[0]?.datalayer_name || 'unknown',
    datalayer_type: datalayerRows[0]?.datalayer_type || 'unknown',
    total_rows: datalayerRows.length,
    categories_summary: Object.keys(byCategory).map(cat => ({
      category: cat,
      count: byCategory[cat].length
    })),
    rows_by_category: byCategory,
    all_rows: datalayerRows
  };
  
  fs.writeFileSync(filepath, JSON.stringify(output, null, 2));
  console.log(`📝 Datalayer formateado guardado en: ${filename}`);
  
  return filepath;
}

/**
 * Escribe un resumen completo del análisis
 */
export function writeSummary(url_id, url, analysisResult, requestRows, datalayerRows) {
  const filename = `summary_url${url_id}_${Date.now()}.json`;
  const filepath = path.join(DEBUG_DIR, filename);
  
  const output = {
    url_id,
    url,
    timestamp: new Date().toISOString(),
    
    // Resumen general
    summary: {
      success: analysisResult.success,
      status_code: analysisResult.statusCode,
      final_url: analysisResult.finalUrl,
      had_redirects: (analysisResult.redirectChain || []).length > 0,
      requests_captured: analysisResult.requests?.length || 0,
      datalayer_captured: analysisResult.datalayer?.success || false
    },
    
    // Requests capturadas
    requests: {
      total: requestRows.length,
      by_provider: getProviderSummary(requestRows),
      sample: requestRows.slice(0, 10)
    },
    
    // Datalayer
    datalayer: datalayerRows ? {
      total: datalayerRows.length,
      type: datalayerRows[0]?.datalayer_type,
      by_category: getCategorySummary(datalayerRows),
      sample: datalayerRows.slice(0, 10)
    } : null,
    
    // Datos completos
    full_analysis: analysisResult,
    full_request_rows: requestRows,
    full_datalayer_rows: datalayerRows
  };
  
  fs.writeFileSync(filepath, JSON.stringify(output, null, 2));
  console.log(`📝 Resumen completo guardado en: ${filename}`);
  
  return filepath;
}

/**
 * Helpers
 */
function getProviderSummary(rows) {
  const summary = {};
  rows.forEach(row => {
    if (row.provider_name) {
      summary[row.provider_name] = (summary[row.provider_name] || 0) + 1;
    }
  });
  return summary;
}

function getCategorySummary(rows) {
  const summary = {};
  rows.forEach(row => {
    if (row.category) {
      summary[row.category] = (summary[row.category] || 0) + 1;
    }
  });
  return summary;
}

/**
 * Limpia archivos antiguos de debug (mantener solo los últimos N)
 */
export function cleanOldDebugFiles(keepLast = 10) {
  const files = fs.readdirSync(DEBUG_DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => ({
      name: f,
      path: path.join(DEBUG_DIR, f),
      time: fs.statSync(path.join(DEBUG_DIR, f)).mtime.getTime()
    }))
    .sort((a, b) => b.time - a.time);
  
  if (files.length > keepLast) {
    const toDelete = files.slice(keepLast);
    toDelete.forEach(file => {
      fs.unlinkSync(file.path);
      console.log(`🗑️ Eliminado archivo antiguo: ${file.name}`);
    });
  }
}

export default {
  writeAnalysisResult,
  writeFormattedRows,
  writeDatalayerRows,
  writeSummary,
  cleanOldDebugFiles
};