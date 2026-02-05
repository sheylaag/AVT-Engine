// utils/semaphore.js
// 🔧 Semáforo para controlar concurrencia de browsers
// Esta implementación permite limitar cuántos análisis se ejecutan simultáneamente

import logger from './logger.js';

class Semaphore {
  constructor(maxConcurrent, name = 'Semaphore') {
    this.maxConcurrent = maxConcurrent;
    this.name = name;
    this.current = 0;
    this.queue = [];
    this.totalAcquired = 0;
    this.totalReleased = 0;
    this.maxQueueLength = 0;
  }

  /**
   * Adquiere un slot del semáforo
   * Si no hay slots disponibles, espera en cola
   */
  async acquire() {
    // Si hay capacidad disponible, tomar inmediatamente
    if (this.current < this.maxConcurrent) {
      this.current++;
      this.totalAcquired++;
      logger.info(`🟢 [${this.name}] Slot adquirido (${this.current}/${this.maxConcurrent})`);
      return;
    }

    // Si no, esperar en cola
    logger.info(`🟡 [${this.name}] En cola - esperando slot libre (cola: ${this.queue.length})`);
    this.maxQueueLength = Math.max(this.maxQueueLength, this.queue.length + 1);
    
    await new Promise(resolve => this.queue.push(resolve));
    
    // Cuando se resuelve, ya se incrementó current
    logger.info(`🟢 [${this.name}] Slot adquirido desde cola (${this.current}/${this.maxConcurrent})`);
  }

  /**
   * Libera un slot del semáforo
   * Si hay procesos en cola, despierta al siguiente
   */
  release() {
    const resolve = this.queue.shift();
    
    if (resolve) {
      // Hay alguien esperando, pasarle el slot
      this.totalAcquired++;
      resolve();
    } else {
      // Nadie esperando, simplemente decrementar
      this.current--;
    }
    
    this.totalReleased++;
    logger.info(`🔴 [${this.name}] Slot liberado (${this.current}/${this.maxConcurrent}, cola: ${this.queue.length})`);
  }

  /**
   * Obtiene estadísticas del semáforo
   */
  getStats() {
    return {
      name: this.name,
      maxConcurrent: this.maxConcurrent,
      currentActive: this.current,
      queueLength: this.queue.length,
      maxQueueLength: this.maxQueueLength,
      totalAcquired: this.totalAcquired,
      totalReleased: this.totalReleased,
      utilizationPercent: ((this.current / this.maxConcurrent) * 100).toFixed(2)
    };
  }

  /**
   * Log de estadísticas
   */
  logStats() {
    const stats = this.getStats();
    logger.info(`📊 [${this.name}] Estadísticas:`);
    logger.info(`   - Activos: ${stats.currentActive}/${stats.maxConcurrent} (${stats.utilizationPercent}%)`);
    logger.info(`   - En cola: ${stats.queueLength} (máx: ${stats.maxQueueLength})`);
    logger.info(`   - Total adquiridos: ${stats.totalAcquired}`);
    logger.info(`   - Total liberados: ${stats.totalReleased}`);
  }

  /**
   * Resetea las estadísticas (no afecta el estado actual)
   */
  resetStats() {
    this.totalAcquired = 0;
    this.totalReleased = 0;
    this.maxQueueLength = 0;
    logger.info(`🔄 [${this.name}] Estadísticas reseteadas`);
  }
}

// ===================================
// INSTANCIA GLOBAL DEL SEMÁFORO
// ===================================
// Configurar según recursos del servidor:
// - 1-2: Servidores pequeños (2GB RAM)
// - 3-5: Servidores medianos (4-8GB RAM)
// - 5-10: Servidores grandes (16GB+ RAM)
const MAX_CONCURRENT_BROWSERS = parseInt(process.env.MAX_CONCURRENT_BROWSERS || '3');

export const browserSemaphore = new Semaphore(MAX_CONCURRENT_BROWSERS, 'BrowserSemaphore');

logger.info(`✅ Semáforo de browsers inicializado: ${MAX_CONCURRENT_BROWSERS} slots`);

// Log de estadísticas cada 5 minutos
setInterval(() => {
  browserSemaphore.logStats();
}, 5 * 60 * 1000);

export default Semaphore;