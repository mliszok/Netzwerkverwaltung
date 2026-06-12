import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

const publicSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  createdAt: true,
  updatedAt: true,
};

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  findAll() {
    return this.prisma.user.findMany({ select: publicSelect, orderBy: { id: 'asc' } });
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: publicSelect });
    if (!user) throw new NotFoundException('Benutzer nicht gefunden');
    return user;
  }

  /** Wirft, falls die E-Mail bereits einem anderen Benutzer gehoert. */
  private async assertEmailFree(email: string, exceptId?: number) {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.id !== exceptId) {
      throw new ConflictException('E-Mail bereits vergeben');
    }
  }

  async create(dto: { name: string; email: string; password: string; role?: Role }) {
    await this.assertEmailFree(dto.email);
    return this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        role: dto.role ?? Role.READER,
        passwordHash: await bcrypt.hash(dto.password, 10),
      },
      select: publicSelect,
    });
  }

  async update(
    id: number,
    dto: { name?: string; email?: string; role?: Role; password?: string },
  ) {
    await this.findOne(id);
    if (dto.email !== undefined) await this.assertEmailFree(dto.email, id);
    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.password) data.passwordHash = await bcrypt.hash(dto.password, 10);
    return this.prisma.user.update({ where: { id }, data, select: publicSelect });
  }

  /** Selbst-Update: erlaubt Name/E-Mail/Passwort, aber keine Rollenaenderung. */
  updateSelf(id: number, dto: { name?: string; email?: string; password?: string }) {
    return this.update(id, { name: dto.name, email: dto.email, password: dto.password });
  }

  async remove(id: number) {
    await this.findOne(id);
    await this.prisma.user.delete({ where: { id } });
    return { success: true };
  }
}
