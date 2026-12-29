import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateBoardDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(100) title!: string;
}

export class AddMemberDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail() email!: string;
  @IsIn(['EDITOR', 'VIEWER']) role!: 'EDITOR' | 'VIEWER';
}

/** Where an item goes in its list: after/before a sibling, or at the end when neither is sent. */
export class PlacementDto {
  @IsOptional() @IsUUID() afterId?: string;
  @IsOptional() @IsUUID() beforeId?: string;
}

export class CreateColumnDto extends PlacementDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(60) title!: string;
}

export class UpdateColumnDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(60) title!: string;
  /** The version you last saw. If someone else changed the column since, you get 409. */
  @IsInt() @Min(1) expectedVersion!: number;
}

export class MoveColumnDto extends PlacementDto {
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class CreateCardDto extends PlacementDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
}

export class UpdateCardDto {
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) description?: string;
  /** The version you last saw. If someone else changed the card since, you get 409 with the current card. */
  @IsInt() @Min(1) expectedVersion!: number;
}

export class MoveCardDto extends PlacementDto {
  @IsUUID() columnId!: string;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
