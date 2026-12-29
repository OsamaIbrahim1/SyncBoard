import { Module } from '@nestjs/common';
import { AccessService } from './access.service';
import { BoardsController } from './boards.controller';
import { BoardsService } from './boards.service';
import { CardsService } from './cards.service';
import { ColumnsService } from './columns.service';

@Module({
  controllers: [BoardsController],
  providers: [AccessService, BoardsService, ColumnsService, CardsService],
  exports: [AccessService],
})
export class BoardsModule {}
