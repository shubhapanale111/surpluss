import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { IProcessedOrderRepository } from '../domain/processed-order-repository.interface.js';

export const PROCESSED_ORDER_REPOSITORY = 'PROCESSED_ORDER_REPOSITORY';

@Injectable()
export class PrismaProcessedOrderRepository
  implements IProcessedOrderRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async insertIfAbsent(
    orderId: string,
    eventId: string,
  ): Promise<{ inserted: boolean }> {
    // ON CONFLICT DO NOTHING: idempotent across crash-replay and concurrent workers.
    // The unique constraint on event_id guarantees exactly-one-row even if the
    // worker crashes after writing but before marking the event COMPLETED.
    const result = await this.prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO processed_orders (id, order_id, event_id, processed_at)
      VALUES (gen_random_uuid(), ${orderId}, ${eventId}, NOW())
      ON CONFLICT (event_id) DO NOTHING
      RETURNING id
    `;
    return { inserted: result.length > 0 };
  }
}
