import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { MemberRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const RANK: Record<MemberRole, number> = { VIEWER: 0, EDITOR: 1, OWNER: 2 };

export function hasRole(actual: MemberRole, minimum: MemberRole): boolean {
  return RANK[actual] >= RANK[minimum];
}

@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns the user's role on the board, or throws. Non-members get 404 so board ids are not discoverable. */
  async assert(boardId: string, userId: string, minimum: MemberRole): Promise<MemberRole> {
    const member = await this.prisma.boardMember.findUnique({
      where: { boardId_userId: { boardId, userId } },
      select: { role: true },
    });
    if (!member) throw new NotFoundException('Board not found');
    if (!hasRole(member.role, minimum)) throw new ForbiddenException(`Requires ${minimum} access`);
    return member.role;
  }
}
