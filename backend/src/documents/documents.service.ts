import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  Logger,
  StreamableFile,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { UploadDocumentDto } from './dto/upload-document.dto.js';
import { Role } from '../generated/prisma/client.js';

import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  mkdir,
  writeFile,
  unlink,
  open,
} from 'node:fs/promises';

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
  ) {}

 async findByPolicy(
  policyId: number,
  userId: number,
  role: Role,
) {
  const policy = await this.prisma.policy.findUnique({
    where: {
      id: policyId,
    },
    include: {
      client: true,
    },
  });

  if (!policy) {
    throw new NotFoundException(
      "L'assurance demandée n'existe pas.",
    );
  }

  if (
    role !== Role.ADMIN &&
    (
      role !== Role.CLIENT ||
      policy.client.userId !== userId
    )
  ) {
    throw new ForbiddenException(
      'Vous ne pouvez pas accéder à ces documents.',
    );
  }

  return this.prisma.document.findMany({
    where: {
      policyId,
    },
    select: {
      id: true,
      name: true,
      type: true,
      createdAt: true,
      policyId: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
  });
}

  async upload(
    file: Express.Multer.File,
    dto: UploadDocumentDto,
  ) {
    const policy = await this.prisma.policy.findUnique({
      where: {
        id: dto.policyId,
      },
    });

    if (!policy) {
      throw new NotFoundException(
        "L'assurance demandée n'existe pas.",
      );
    }

    const filename = `${randomUUID()}.pdf`;

    const directory = join(
      process.cwd(),
      'uploads',
      'documents',
    );

    await mkdir(directory, {
      recursive: true,
    });

    const filePath = join(directory, filename);

    await writeFile(filePath, file.buffer, {
      flag: 'wx',
    });

    try {
      return await this.prisma.document.create({
        data: {
          name: file.originalname,
          filePath: `uploads/documents/${filename}`,
          type: dto.type,
          policyId: dto.policyId,
        },
      });
    } catch (error) {
      await unlink(filePath).catch(() => {
        this.logger.error(
          `Impossible de supprimer le fichier ${filename}`,
        );
      });

      throw error;
    }
  }

  async download(
    documentId: number,
    userId: number,
    role: Role,
  ) {
    const document = await this.prisma.document.findUnique({
      where: {
        id: documentId,
      },
      include: {
        policy: {
          include: {
            client: true,
          },
        },
      },
    });

    if (!document) {
      throw new NotFoundException(
        "Le document n'existe pas.",
      );
    }

    if (
      role !== Role.ADMIN &&
      (
        role !== Role.CLIENT ||
        document.policy.client.userId !== userId
      )
    ) {
      throw new ForbiddenException(
        'Vous ne pouvez pas accéder à ce document.',
      );
    }

    const match = document.filePath.match(
      /^uploads\/documents\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.pdf)$/i,
    );

    if (!match) {
      throw new NotFoundException(
        'Chemin du document invalide.',
      );
    }

    const filePath = join(
      process.cwd(),
      'uploads',
      'documents',
      match[1],
    );

    const fileHandle = await open(filePath, 'r').catch(() => {
      throw new NotFoundException(
        'Le fichier PDF est introuvable.',
      );
    });

    return new StreamableFile(
      fileHandle.createReadStream(),
      {
        type: 'application/pdf',
        disposition: `attachment; filename="document-${document.id}.pdf"`,
      },
    );
  }
}
