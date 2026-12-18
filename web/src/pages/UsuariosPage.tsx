import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ModuloId } from '@server/modulos';
import type { UsuarioPainel, UsuariosResponse } from '@server/types';
import { api } from '../api/client';
import { Card, Tabela } from '../components/ui';
import { dataBR } from '../lib/format';

interface Form { usuario: string; senha: string; modulos: ModuloId[]; ativo: boolean }
const NOVO: Form = { usuario: '', senha: '', modulos: [], ativo: true };

/** Cadastro de usuários e dos módulos de cada um (só o administrador principal, o PAINEL_USUARIO do .env). */
export default function UsuariosPage() {
  const [d, setD] = useState<UsuariosResponse | null>(null);
  const [editando, setEditando] = useState<string | null>(null); // null = cadastrando um novo
  const [f, setF] = useState<Form>(NOVO);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);

  const carregar = useCallback(() => api.usuarios().then(setD).catch(e => setMsg({ ok: false, texto: (e as Error).message })), []);
  useEffect(() => { void carregar(); }, [carregar]);

  if (!d) return msg ? <div className="erro">{msg.texto}</div> : null;

  const nomeModulo = (id: ModuloId) => d.modulos.find(m => m.id === id)?.nome ?? id;
  const grupos = [...new Set(d.modulos.map(m => m.grupo))];
  const alternar = (id: ModuloId) => setF(x => ({ ...x, modulos: x.modulos.includes(id) ? x.modulos.filter(m => m !== id) : [...x.modulos, id] }));

  const editar = (u: UsuarioPainel) => {
    setEditando(u.usuario); setMsg(null); setConfirmaExcluir(false);
    setF({ usuario: u.usuario, senha: '', modulos: u.modulos, ativo: u.ativo });
  };
  const novo = () => { setEditando(null); setF(NOVO); setConfirmaExcluir(false); };

  /** Roda a chamada, mostra o resultado e recarrega a lista. */
  const executar = async (acao: () => Promise<unknown>, texto: string) => {
    setOcupado(true); setMsg(null);
    try { await acao(); setMsg({ ok: true, texto }); novo(); await carregar(); }
    catch (e) { setMsg({ ok: false, texto: (e as Error).message }); }
    finally { setOcupado(false); }
  };

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    if (editando) {
      void executar(() => api.atualizarUsuario(editando, { modulos: f.modulos, ativo: f.ativo, ...(f.senha ? { senha: f.senha } : {}) }),
        `Usuário ${editando} atualizado.`);
    } else {
      void executar(() => api.criarUsuario({ usuario: f.usuario.trim(), senha: f.senha, modulos: f.modulos }), `Usuário ${f.usuario.trim()} cadastrado.`);
    }
  };

  return (
    <>
      <Card titulo={editando ? `Editar ${editando}` : 'Novo usuário'}>
        <form onSubmit={salvar}>
          <div className="form">
            <label>Usuário
              <input value={f.usuario} onChange={e => setF({ ...f, usuario: e.target.value })} disabled={!!editando}
                placeholder="ex.: maria.silva" autoComplete="off" required minLength={3} maxLength={40} pattern="[a-z0-9._\-]+" />
              <span className="hint">Letras minúsculas, números, ponto, hífen e sublinhado.</span>
            </label>
            <label>{editando ? 'Nova senha' : 'Senha'}
              <input type="password" value={f.senha} onChange={e => setF({ ...f, senha: e.target.value })} autoComplete="new-password"
                required={!editando} minLength={8} placeholder={editando ? 'deixe vazio para manter a atual' : 'mínimo 8 caracteres'} />
            </label>
            <fieldset className="full">
              <legend>Módulos que este usuário acessa</legend>
              {grupos.map(g => (
                <div key={g}>
                  <small className="muted bloco">{g || 'Painel'}</small>
                  {d.modulos.filter(m => m.grupo === g).map(m => (
                    <label key={m.id} className="check">
                      <input type="checkbox" checked={f.modulos.includes(m.id)} onChange={() => alternar(m.id)} />{m.nome}
                    </label>
                  ))}
                </div>
              ))}
              <p>
                <button type="button" className="sec" onClick={() => setF({ ...f, modulos: d.modulos.map(m => m.id) })}>Marcar todos</button>{' '}
                <button type="button" className="sec" onClick={() => setF({ ...f, modulos: [] })}>Limpar</button>
              </p>
              <span className="hint">Configurações, usuários e importação de relatórios são só do administrador. Sem nenhum módulo o usuário não consegue usar o painel.</span>
            </fieldset>
            {editando && (
              <label className="full check">
                <input type="checkbox" checked={f.ativo} onChange={e => setF({ ...f, ativo: e.target.checked })} />
                Ativo (desmarcado, o usuário não consegue entrar)
              </label>
            )}
          </div>
          <p className="acoes">
            <button type="submit" disabled={ocupado}>{editando ? 'Salvar alterações' : 'Cadastrar usuário'}</button>
            {editando && <button type="button" className="sec" onClick={novo} disabled={ocupado}>Cancelar</button>}
            {editando && !confirmaExcluir && <button type="button" className="sec perigo" onClick={() => setConfirmaExcluir(true)} disabled={ocupado}>Excluir</button>}
            {editando && confirmaExcluir && (
              <button type="button" className="sec perigo" disabled={ocupado}
                onClick={() => void executar(() => api.excluirUsuario(editando), `Usuário ${editando} excluído.`)}>Confirmar exclusão</button>
            )}
          </p>
          {msg && <p className={`msg ${msg.ok ? 'ok' : 'err'}`}>{msg.texto}</p>}
        </form>
      </Card>

      <Card titulo={`Usuários (${d.usuarios.length})`}>
        <p className="muted">Clique em um usuário para alterar os módulos, trocar a senha, desativar ou excluir. O administrador principal é o do arquivo .env e acessa tudo.</p>
        <Tabela linhas={d.usuarios} aoClicar={editar} podeClicar={u => !u.principal} tituloLinha={u => `Editar ${u.usuario}`} colunas={[
          { t: 'Usuário', f: u => <><b>{u.usuario}</b>{u.principal && <span className="tag melhor">administrador</span>}</> },
          { t: 'Módulos', f: u => (u.principal ? 'Todos' : u.modulos.length ? u.modulos.map(nomeModulo).join(', ') : <span className="muted">nenhum</span>) },
          { t: 'Situação', f: u => <span className={`tag ${u.ativo ? 'quitada' : 'vencida'}`}>{u.ativo ? 'Ativo' : 'Inativo'}</span> },
          { t: 'Criado em', f: u => dataBR(u.criado.slice(0, 10)), sec: true },
        ]} />
      </Card>
    </>
  );
}
