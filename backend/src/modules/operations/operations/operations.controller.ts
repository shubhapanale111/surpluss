import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { OperationsService } from './operations.service.js';

@Controller('operations/events')
export class OperationsController {
  constructor(private readonly ops: OperationsService) {}

  @Get()
  listEvents(
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
  ) {
    return this.ops.listEvents(limit, offset);
  }

  @Get(':id')
  getEvent(@Param('id') id: string) {
    return this.ops.getEvent(id);
  }

  @Post(':id/retry')
  retryEvent(@Param('id') id: string) {
    return this.ops.retryEvent(id);
  }
}
