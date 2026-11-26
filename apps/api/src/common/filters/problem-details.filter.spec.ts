import { BadRequestException, ConflictException, ForbiddenException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProblemDetailsFilter } from './problem-details.filter';

describe('ProblemDetailsFilter', () => {
  const filter = new ProblemDetailsFilter();

  function createMockHost(url = '/api/v1/users', headers: Record<string, string> = {}) {
    const jsonMock = vi.fn();
    const headerMock = vi.fn().mockReturnThis();
    const statusMock = vi.fn().mockReturnValue({ json: jsonMock, header: headerMock });

    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ url, headers, method: 'POST' }),
        getResponse: () => ({ status: statusMock, header: headerMock, json: jsonMock }),
      }),
    } as unknown as ArgumentsHost;

    return { host, statusMock, jsonMock, headerMock };
  }

  it('formats standard HttpException into Problem Details format', () => {
    const { host, statusMock, jsonMock, headerMock } = createMockHost();
    const exception = new ForbiddenException('Acesso negado.');

    filter.catch(exception, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
    expect(headerMock).toHaveBeenCalledWith('Content-Type', 'application/problem+json');
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'https://appstart.example/problems/forbidden',
        title: 'Acesso negado',
        status: 403,
        detail: 'Acesso negado.',
        instance: '/api/v1/users',
        code: 'FORBIDDEN',
        timestamp: expect.any(String),
      }),
    );
  });

  it('formats validation errors into structured errors map', () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const exception = new BadRequestException({
      message: ['email Informe um e-mail válido.', 'name Nome deve possuir entre 2 e 120 caracteres.'],
      error: 'Bad Request',
      statusCode: 400,
    });

    filter.catch(exception, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'https://appstart.example/problems/validation-error',
        title: 'Dados inválidos',
        status: 400,
        code: 'VALIDATION_ERROR',
        errors: {
          email: ['Informe um e-mail válido.'],
          name: ['Nome deve possuir entre 2 e 120 caracteres.'],
        },
      }),
    );
  });

  it('includes requestId when present in headers', () => {
    const { host, jsonMock } = createMockHost('/api/v1/users', { 'x-request-id': 'req-12345' });
    const exception = new BadRequestException('Erro de validação');

    filter.catch(exception, host);

    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req-12345',
      }),
    );
  });
  it('leva os campos de extensions para a raiz da resposta (membros de extensão da RFC 7807)', () => {
    const { host, statusMock, jsonMock } = createMockHost('/api/v1/agendamentos');
    const exception = new ConflictException({
      message: 'Horário indisponível.',
      code: 'HORARIO_INDISPONIVEL',
      extensions: { proximosHorariosLivres: [{ slotId: 's1' }] },
    });

    filter.catch(exception, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    const corpo = jsonMock.mock.calls[0][0];
    expect(corpo).toMatchObject({
      status: 409,
      code: 'HORARIO_INDISPONIVEL',
      detail: 'Horário indisponível.',
      proximosHorariosLivres: [{ slotId: 's1' }],
    });
    expect(corpo).not.toHaveProperty('extensions');
  });

  it('não deixa extensions sobrescrever os campos padrão', () => {
    const { host, jsonMock } = createMockHost('/api/v1/agendamentos');
    const exception = new ConflictException({
      message: 'Conflito.',
      extensions: { status: 200, detail: 'tudo certo', instance: '/outro' },
    });

    filter.catch(exception, host);

    expect(jsonMock.mock.calls[0][0]).toMatchObject({
      status: 409,
      detail: 'Conflito.',
      instance: '/api/v1/agendamentos',
    });
  });

  it('não deixa extensions trocar code, type nem errors', () => {
    const { host, jsonMock } = createMockHost('/api/v1/agendamentos');
    const exception = new BadRequestException({
      message: 'Inválido.',
      errors: { slotId: ['Horário não encontrado na agenda.'] },
      extensions: { code: 'OUTRO', type: 'x', errors: { forjado: ['sim'] }, title: 'forjado' },
    });

    filter.catch(exception, host);

    expect(jsonMock.mock.calls[0][0]).toMatchObject({
      code: 'BAD_REQUEST',
      type: 'https://appstart.example/problems/bad-request',
      title: 'Requisição inválida',
      errors: { slotId: ['Horário não encontrado na agenda.'] },
    });
  });

  it.each([null, 'texto'])('ignora extensions = %s', (extensions) => {
    const { host, jsonMock } = createMockHost();
    filter.catch(new ConflictException({ message: 'Conflito.', extensions }), host);

    expect(jsonMock.mock.calls[0][0]).toMatchObject({ status: 409, detail: 'Conflito.' });
  });

  it('ignora extensions que não é objeto', () => {
    const { host, jsonMock } = createMockHost();
    filter.catch(new ConflictException({ message: 'Conflito.', extensions: ['a'] }), host);

    expect(Object.keys(jsonMock.mock.calls[0][0])).not.toContain('0');
  });
});
