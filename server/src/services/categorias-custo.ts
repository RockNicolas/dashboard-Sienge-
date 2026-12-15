// Agrupa o custo pelo nome do plano financeiro do Sienge, para a diretoria ver para onde foi o dinheiro.
// A ordem importa: o primeiro grupo que casa leva o plano. Plano que não casa com nenhum vai para "Outros".
import type { CategoriaCusto } from '../types';

const GRUPOS: [CategoriaCusto, RegExp][] = [
  ['Adiantamentos a fornecedores', /adiantamento aos fornecedores/i],
  ['Impostos sobre a receita', /\b(cofins|pis|iss|irpj|csll)\b|recolhimento de iss/i],
  ['Mão de obra própria', /sal[aá]rio|folha|rescis|fgts|\binss\b|cesta|vale |vale-|f[eé]rias|13[ºo°]|hora extra|horas extras|sindical|pens[aã]o|seguro de vida|exame|m[eé]dic|plano de sa[uú]de|pr[oó]-labore|encargo/i],
  ['Equipamentos e veículos', /loca[cç][aã]o de (m[aá]quina|ve[ií]culo|equipamento)|combust|veicular|ve[ií]culo|equipamento|banheiro/i],
  ['Materiais', /materia|concreto|ferragem|\ba[cç]o\b|cimento|areia|brita|\bepi\b|conglomerad|pavimenta|tubo|madeira|ferramenta/i],
  ['Serviços e subempreiteiros', /servi[cç]o|empreit|terceiriz|transporte|topograf|laborat|consultoria/i],
];

export const CATEGORIAS: CategoriaCusto[] = [
  'Mão de obra própria', 'Equipamentos e veículos', 'Materiais', 'Serviços e subempreiteiros',
  'Impostos sobre a receita', 'Adiantamentos a fornecedores', 'Outros',
];

export const categoriaDoPlano = (nome: string): CategoriaCusto => GRUPOS.find(([, re]) => re.test(nome))?.[0] ?? 'Outros';
