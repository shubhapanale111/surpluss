export interface IProcessedOrderRepository {
  /**
   * Insert exactly one row into processed_orders.
   * ON CONFLICT (event_id) DO NOTHING ensures idempotency on crash-replay.
   */
  insertIfAbsent(orderId: string, eventId: string): Promise<{ inserted: boolean }>;
}
