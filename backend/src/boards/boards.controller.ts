import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common/auth';
import { BoardsService } from './boards.service';
import { CardsService } from './cards.service';
import { ColumnsService } from './columns.service';
import {
  AddMemberDto,
  CreateBoardDto,
  CreateCardDto,
  CreateColumnDto,
  MoveCardDto,
  MoveColumnDto,
  UpdateCardDto,
  UpdateColumnDto,
} from './dto/boards.dto';

const uuid = new ParseUUIDPipe();

@ApiTags('boards')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class BoardsController {
  constructor(
    private readonly boards: BoardsService,
    private readonly columns: ColumnsService,
    private readonly cards: CardsService,
  ) {}

  @Post('boards')
  createBoard(@CurrentUser() u: AuthUser, @Body() dto: CreateBoardDto) {
    return this.boards.create(u.id, dto);
  }

  @Get('boards')
  listBoards(@CurrentUser() u: AuthUser) {
    return this.boards.list(u.id);
  }

  @Get('boards/:boardId')
  getBoard(@CurrentUser() u: AuthUser, @Param('boardId', uuid) boardId: string) {
    return this.boards.get(u.id, boardId);
  }

  @Post('boards/:boardId/members')
  addMember(@CurrentUser() u: AuthUser, @Param('boardId', uuid) boardId: string, @Body() dto: AddMemberDto) {
    return this.boards.addMember(u.id, boardId, dto);
  }

  @Get('boards/:boardId/activity')
  activity(
    @CurrentUser() u: AuthUser,
    @Param('boardId', uuid) boardId: string,
    @Query('limit', new ParseIntPipe({ optional: true })) limit = 50,
  ) {
    return this.boards.activity(u.id, boardId, limit);
  }

  @Post('boards/:boardId/columns')
  createColumn(@CurrentUser() u: AuthUser, @Param('boardId', uuid) boardId: string, @Body() dto: CreateColumnDto) {
    return this.columns.create(u.id, boardId, dto);
  }

  @Patch('columns/:columnId')
  updateColumn(@CurrentUser() u: AuthUser, @Param('columnId', uuid) id: string, @Body() dto: UpdateColumnDto) {
    return this.columns.update(u.id, id, dto);
  }

  @Post('columns/:columnId/move')
  @HttpCode(200)
  moveColumn(@CurrentUser() u: AuthUser, @Param('columnId', uuid) id: string, @Body() dto: MoveColumnDto) {
    return this.columns.move(u.id, id, dto);
  }

  @Delete('columns/:columnId')
  @HttpCode(204)
  deleteColumn(@CurrentUser() u: AuthUser, @Param('columnId', uuid) id: string) {
    return this.columns.remove(u.id, id);
  }

  @Post('columns/:columnId/cards')
  createCard(@CurrentUser() u: AuthUser, @Param('columnId', uuid) columnId: string, @Body() dto: CreateCardDto) {
    return this.cards.create(u.id, columnId, dto);
  }

  @Patch('cards/:cardId')
  updateCard(@CurrentUser() u: AuthUser, @Param('cardId', uuid) id: string, @Body() dto: UpdateCardDto) {
    return this.cards.update(u.id, id, dto);
  }

  @Post('cards/:cardId/move')
  @HttpCode(200)
  moveCard(@CurrentUser() u: AuthUser, @Param('cardId', uuid) id: string, @Body() dto: MoveCardDto) {
    return this.cards.move(u.id, id, dto);
  }

  @Delete('cards/:cardId')
  @HttpCode(204)
  deleteCard(@CurrentUser() u: AuthUser, @Param('cardId', uuid) id: string) {
    return this.cards.remove(u.id, id);
  }
}
