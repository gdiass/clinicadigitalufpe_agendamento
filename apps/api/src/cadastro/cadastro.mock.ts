import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  CadastroProvider,
  Clinica,
  NovoPaciente,
  Paciente,
  Profissional,
  Servico,
} from './cadastro.provider';

const CLINICAS: Clinica[] = [
  { id: '00000000-0000-4000-a000-000000000001', nome: 'Clínica Digital UFPE' },
];

const SERVICOS: Servico[] = [
  { id: '00000000-0000-4000-a000-000000000002', nome: 'Fisioterapia' },
];

const PROFISSIONAIS: Profissional[] = [
  { id: '00000000-0000-4000-a000-000000000010', nome: 'Dra. Ana Lima' },
  { id: '00000000-0000-4000-a000-000000000011', nome: 'Dr. Rui Costa' },
];

const PACIENTES: Paciente[] = [
  {
    id: '00000000-0000-4000-a000-000000000020',
    nome: 'Carlos Souza Teste',
    dataNascimento: '1985-03-12',
    cns: '700000000000001',
  },
  {
    id: '00000000-0000-4000-a000-000000000021',
    nome: 'Luana Teste Silva',
    dataNascimento: '1992-07-25',
    cns: '700000000000002',
  },
  {
    id: '00000000-0000-4000-a000-000000000022',
    nome: 'Maria Teste Oliveira',
    dataNascimento: '1978-11-03',
    cns: '700000000000003',
  },
  {
    id: '00000000-0000-4000-a000-000000000023',
    nome: 'Maria Teste Oliveira',
    dataNascimento: '2001-02-18',
  },
];

// Tira acentos e maiúsculas, para "joao" encontrar "João".
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

@Injectable()
export class CadastroMockProvider implements CadastroProvider {
  /**
   * Pacientes desta instância: os do seed mais os cadastrados pela recepção.
   * Ficam só em memória, então os novos somem quando a API reinicia.
   */
  private readonly pacientes: Paciente[] = PACIENTES.map((p) => ({ ...p }));

  async buscarPacientes(termo: string): Promise<Paciente[]> {
    const busca = normalizar(termo);
    if (busca === '') {
      return [];
    }
    // Só números = o usuário digitou um CNS: exige o número inteiro,
    // para um pedaço do número não trazer o paciente errado.
    if (/^\d+$/.test(busca)) {
      return this.pacientes.filter((paciente) => paciente.cns === busca);
    }
    return this.pacientes.filter(
      (paciente) =>
        normalizar(paciente.nome).includes(busca)
        || (paciente.nomeCivil ? normalizar(paciente.nomeCivil).includes(busca) : false),
    );
  }

  async obterPaciente(id: string): Promise<Paciente | null> {
    return this.pacientes.find((p) => p.id === id) ?? null;
  }

  async listarPacientes(): Promise<Paciente[]> {
    return [...this.pacientes].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  async cadastrarPaciente(dados: NovoPaciente): Promise<Paciente> {
    const nomeSocial = dados.nomeSocial?.trim();
    const paciente: Paciente = {
      id: randomUUID(),
      nome: nomeSocial || dados.nomeCivil.trim(),
      ...(nomeSocial ? { nomeCivil: dados.nomeCivil.trim() } : {}),
      dataNascimento: dados.dataNascimento,
      telefone: dados.telefone.trim(),
      ...(dados.email?.trim() ? { email: dados.email.trim() } : {}),
    };
    this.pacientes.push(paciente);
    return { ...paciente };
  }

  async listarProfissionais(): Promise<Profissional[]> {
    return PROFISSIONAIS;
  }

  async obterProfissional(id: string): Promise<Profissional | null> {
    return PROFISSIONAIS.find((p) => p.id === id) ?? null;
  }

  async listarServicos(): Promise<Servico[]> {
    return SERVICOS;
  }

  async listarClinicas(): Promise<Clinica[]> {
    return CLINICAS;
  }
}