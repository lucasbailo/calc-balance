/* =========================================================================
   Ficha de Recálculo Peso e Balanceamento — lógica
   --------------------------------------------------------------------------
   Cálculos (referência: AC 43.13-1B, Cap. 10, Seção 2):

       momento_item     = peso_item * braço_item
       diferença_peso   = total_instalado - total_removido
       diferença_momento = total_momento_instalado - total_momento_removido
       novo_PB          = PB_anterior + diferença_peso
       novo_momento     = momento_anterior + diferença_momento
       novo_CG          = novo_momento / novo_PB

   Envelope de CG:
       O POH pode definir múltiplas faixas de peso, cada uma com seu
       próprio envelope de CG (ex.: Cessna 210L tem 37,0–53,8 até 3000 lb
       e 42,5–53,0 até 3800 lb). A calculadora seleciona automaticamente
       a faixa cujo "peso até" é o menor que ainda comporta o novo PB.
   ========================================================================= */

(function () {
    'use strict';

    // ---------------------------------------------------------------------
    // Constantes e referências do DOM
    // ---------------------------------------------------------------------

    const STORAGE_KEY = 'calc-balance:ficha';

    /** Campos simples (input texto/data) salvos pela aplicação. */
    const CAMPOS_SIMPLES = [
        'matricula', 'modelo',
        'empresa-info',
        'ficha-anterior', 'data-anterior',
        'pb-anterior', 'cg-anterior', 'momento-anterior',
        'data-recalculo',
        'peso-max', 'configuracao',
        'ficha-ref-num', 'empresa-anterior', 'dac-num'
    ];

    /** Pares de campos espelhados (mesma informação em dois lugares). */
    const ESPELHOS = [
        ['ficha-anterior', 'ficha-ref-num']
    ];

    /**
     * Envelopes default (Cessna 210L, conforme ficha 048/2009 — Birigui).
     * Cada envelope: { pesoAte, cgMin, cgMax }, todos como string pt-BR.
     * O usuário pode adicionar/remover faixas livremente.
     */
    const ENVELOPES_DEFAULT = [
        { pesoAte: '3000', cgMin: '37,0', cgMax: '53,8' },
        { pesoAte: '3800', cgMin: '42,5', cgMax: '53,0' }
    ];

    const tbodyRemovidos  = document.querySelector('tbody.secao-removidos');
    const tbodyInstalados = document.querySelector('tbody.secao-instalados');
    const tbodyEnvelopes  = document.getElementById('envelopes-tbody');

    // ---------------------------------------------------------------------
    // Utilitários numéricos (formato pt-BR)
    // ---------------------------------------------------------------------

    function parseNumeroBR(texto) {
        if (texto === null || texto === undefined) return NaN;
        const limpo = String(texto).trim();
        if (limpo === '') return NaN;
        let n = limpo.replace(/\s+/g, '');
        if (n.indexOf(',') >= 0) n = n.replace(/\./g, '').replace(',', '.');
        const r = Number(n);
        return Number.isFinite(r) ? r : NaN;
    }

    function formatarBR(numero, casas) {
        if (!Number.isFinite(numero)) return '';
        return numero.toLocaleString('pt-BR', {
            minimumFractionDigits: casas,
            maximumFractionDigits: casas
        });
    }

    /** Formata com sinal "- 2,94" / "12,34" — formato visual da ficha original. */
    function formatarBRComSinal(numero, casas) {
        if (!Number.isFinite(numero)) return '';
        const abs = Math.abs(numero).toLocaleString('pt-BR', {
            minimumFractionDigits: casas,
            maximumFractionDigits: casas
        });
        return numero < 0 ? '- ' + abs : abs;
    }

    function lerNumero(input) {
        if (!input) return NaN;
        const t = input.value;
        if (t.trim() === '') {
            input.classList.remove('invalido');
            return NaN;
        }
        const n = parseNumeroBR(t);
        if (!Number.isFinite(n)) {
            input.classList.add('invalido');
            return NaN;
        }
        input.classList.remove('invalido');
        return n;
    }

    function formatarDataBR(iso) {
        if (!iso) return '';
        const p = iso.split('-');
        return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
    }

    // ---------------------------------------------------------------------
    // Tabelas de itens (linhas dinâmicas)
    // ---------------------------------------------------------------------

    function adicionarLinha(tbody, dados) {
        dados = dados || {};
        const tr = document.createElement('tr');
        tr.className = 'linha-item';

        // Descrição
        const tdDesc = document.createElement('td');
        tdDesc.className = 'col-rotulo';
        const inDesc = document.createElement('input');
        inDesc.type = 'text';
        inDesc.placeholder = 'Descrição (ex.: Servo Pitch)';
        inDesc.dataset.campo = 'descricao';
        if (dados.descricao) inDesc.value = dados.descricao;
        tdDesc.appendChild(inDesc);

        const btnRemover = document.createElement('button');
        btnRemover.type = 'button';
        btnRemover.className = 'btn-remover-linha no-print';
        btnRemover.title = 'Remover esta linha';
        btnRemover.textContent = '✕';
        btnRemover.addEventListener('click', () => {
            tr.remove();
            recalcular();
            salvarLocal();
        });
        tdDesc.appendChild(btnRemover);
        tr.appendChild(tdDesc);

        // Peso, Braço
        ['peso', 'braco'].forEach((campo) => {
            const td = document.createElement('td');
            td.className = 'col-num';
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.inputMode = 'decimal';
            inp.placeholder = '0,00';
            inp.dataset.campo = campo;
            if (dados[campo] !== undefined && dados[campo] !== '') inp.value = dados[campo];
            td.appendChild(inp);
            tr.appendChild(td);
        });

        // Momento (calculado, somente leitura)
        const tdMom = document.createElement('td');
        tdMom.className = 'col-num td-momento';
        tdMom.textContent = '0,00';
        tr.appendChild(tdMom);

        tbody.appendChild(tr);
        return tr;
    }

    function lerItensTabela(tbody) {
        const itens = [];
        tbody.querySelectorAll('tr.linha-item').forEach((tr) => {
            const inputs = tr.querySelectorAll('input');
            const descricao = inputs[0].value.trim();
            const peso = lerNumero(inputs[1]);
            const braco = lerNumero(inputs[2]);
            const momento = (Number.isFinite(peso) && Number.isFinite(braco))
                ? peso * braco : NaN;
            tr.querySelector('.td-momento').textContent =
                Number.isFinite(momento) ? formatarBR(momento, 2) : '—';
            itens.push({ descricao, peso, braco, momento });
        });
        return itens;
    }

    function somar(itens, chave) {
        let s = 0;
        itens.forEach((it) => { if (Number.isFinite(it[chave])) s += it[chave]; });
        return s;
    }

    // ---------------------------------------------------------------------
    // Envelopes de CG (linhas dinâmicas)
    // ---------------------------------------------------------------------

    /** Cria uma linha da tabela de envelopes. */
    function adicionarEnvelope(env) {
        env = env || {};
        const tr = document.createElement('tr');
        tr.className = 'envelope-row';

        // Peso até
        const tdPeso = document.createElement('td');
        const inPeso = document.createElement('input');
        inPeso.type = 'text';
        inPeso.inputMode = 'decimal';
        inPeso.dataset.campo = 'pesoAte';
        inPeso.placeholder = '3000';
        if (env.pesoAte !== undefined) inPeso.value = env.pesoAte;
        tdPeso.appendChild(inPeso);
        tr.appendChild(tdPeso);

        // CG mín / dianteiro
        const tdMin = document.createElement('td');
        const inMin = document.createElement('input');
        inMin.type = 'text';
        inMin.inputMode = 'decimal';
        inMin.dataset.campo = 'cgMin';
        inMin.placeholder = '37,0';
        if (env.cgMin !== undefined) inMin.value = env.cgMin;
        tdMin.appendChild(inMin);
        tr.appendChild(tdMin);

        // CG máx / traseiro
        const tdMax = document.createElement('td');
        const inMax = document.createElement('input');
        inMax.type = 'text';
        inMax.inputMode = 'decimal';
        inMax.dataset.campo = 'cgMax';
        inMax.placeholder = '53,8';
        if (env.cgMax !== undefined) inMax.value = env.cgMax;
        tdMax.appendChild(inMax);
        tr.appendChild(tdMax);

        // Ação
        const tdAcao = document.createElement('td');
        tdAcao.className = 'col-acao no-print';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-remover-envelope';
        btn.title = 'Remover esta faixa';
        btn.textContent = '✕';
        btn.addEventListener('click', () => {
            tr.remove();
            recalcular();
            salvarLocal();
        });
        tdAcao.appendChild(btn);
        tr.appendChild(tdAcao);

        tbodyEnvelopes.appendChild(tr);
        return tr;
    }

    /** Lê todas as faixas de envelope da tabela. */
    function lerEnvelopes() {
        const lista = [];
        tbodyEnvelopes.querySelectorAll('tr.envelope-row').forEach((tr) => {
            const inputs = tr.querySelectorAll('input');
            lista.push({
                tr,
                pesoAte: lerNumero(inputs[0]),
                cgMin:   lerNumero(inputs[1]),
                cgMax:   lerNumero(inputs[2])
            });
        });
        return lista;
    }

    /**
     * Seleciona o envelope aplicável: o de menor "peso até" cujo limite
     * ainda comporta o peso fornecido. Retorna null se nenhum aplica
     * (peso excede todos os envelopes definidos).
     */
    function selecionarEnvelope(envelopes, peso) {
        const validos = envelopes
            .filter(e => Number.isFinite(e.pesoAte) && Number.isFinite(e.cgMin) && Number.isFinite(e.cgMax))
            .sort((a, b) => a.pesoAte - b.pesoAte);
        return validos.find(e => peso <= e.pesoAte) || null;
    }

    /** Marca visualmente o envelope aplicado (verde). */
    function destacarEnvelopeAplicado(envelopeAplicado) {
        tbodyEnvelopes.querySelectorAll('tr.envelope-row').forEach((tr) => {
            tr.classList.remove('envelope-aplicado');
        });
        if (envelopeAplicado && envelopeAplicado.tr) {
            envelopeAplicado.tr.classList.add('envelope-aplicado');
        }
    }

    // ---------------------------------------------------------------------
    // Cálculo principal (recalculado em tempo real)
    // ---------------------------------------------------------------------

    function recalcular() {
        const itensRem  = lerItensTabela(tbodyRemovidos);
        const itensInst = lerItensTabela(tbodyInstalados);
        const totalPesoRem  = somar(itensRem,  'peso');
        const totalMomRem   = somar(itensRem,  'momento');
        const totalPesoInst = somar(itensInst, 'peso');
        const totalMomInst  = somar(itensInst, 'momento');

        document.getElementById('total-peso-removido').textContent     = formatarBR(totalPesoRem,  2);
        document.getElementById('total-momento-removido').textContent  = formatarBR(totalMomRem,  2);
        document.getElementById('total-peso-instalado').textContent    = formatarBR(totalPesoInst, 2);
        document.getElementById('total-momento-instalado').textContent = formatarBR(totalMomInst, 2);

        const difPeso = totalPesoInst - totalPesoRem;
        const difMom  = totalMomInst  - totalMomRem;
        const elDifPeso = document.getElementById('dif-peso');
        const elDifMom  = document.getElementById('dif-momento');
        elDifPeso.textContent = formatarBRComSinal(difPeso, 2);
        elDifMom.textContent  = formatarBRComSinal(difMom,  2);
        aplicarSinalCor(elDifPeso, difPeso);
        aplicarSinalCor(elDifMom,  difMom);

        const pbAnt  = lerNumero(document.getElementById('pb-anterior'));
        const momAnt = lerNumero(document.getElementById('momento-anterior'));

        let novoPB = NaN, novoMom = NaN, novoCG = NaN;
        const faltamDados = !Number.isFinite(pbAnt) || pbAnt <= 0 || !Number.isFinite(momAnt);

        if (!faltamDados) {
            novoPB  = pbAnt + difPeso;
            novoMom = momAnt + difMom;
            if (novoPB > 0) novoCG = novoMom / novoPB;
        }

        document.getElementById('novo-pb').textContent      = Number.isFinite(novoPB)  ? formatarBR(novoPB,  2) : '—';
        document.getElementById('novo-momento').textContent = Number.isFinite(novoMom) ? formatarBR(novoMom, 2) : '—';
        document.getElementById('novo-cg').textContent      = Number.isFinite(novoCG)  ? formatarBR(novoCG,  2) : '—';

        const mtow = lerNumero(document.getElementById('peso-max'));
        const envelopes = lerEnvelopes();
        const envelopeAplicado = Number.isFinite(novoPB) ? selecionarEnvelope(envelopes, novoPB) : null;
        destacarEnvelopeAplicado(envelopeAplicado);

        atualizarConclusao({
            novoPB, novoCG, novoMom,
            mtow, envelopeAplicado, envelopesValidos: envelopes.length > 0,
            faltamDados
        });

        atualizarIdentificacaoPrint();
    }

    function aplicarSinalCor(el, valor) {
        el.classList.remove('positivo', 'negativo');
        if (!Number.isFinite(valor)) return;
        if (valor > 0) el.classList.add('positivo');
        else if (valor < 0) el.classList.add('negativo');
    }

    function atualizarIdentificacaoPrint() {
        const matricula = (document.getElementById('matricula').value || '').trim();
        const modelo    = (document.getElementById('modelo').value || '').trim();
        const config    = (document.getElementById('configuracao').value || '').trim();
        const el = document.getElementById('ident-aeronave-print');
        const partes = [];
        if (matricula) partes.push(`Aeronave: ${matricula}`);
        if (modelo)    partes.push(`Modelo: ${modelo}`);
        if (config)    partes.push(`Configuração: ${config}`);
        if (partes.length) {
            el.textContent = partes.join('   |   ');
            el.hidden = false;
        } else {
            el.textContent = '';
            el.hidden = true;
        }
    }

    /**
     * Gera o texto narrativo da conclusão, no formato da ficha original.
     * Ex.: "...permanece dentro dos limites operacionais estabelecidos pelo POH
     *       (3000 lb or less: 37,0 to 53,8 pol)."
     */
    function atualizarConclusao(ctx) {
        const elBox   = document.getElementById('conclusao');
        const elTexto = document.getElementById('conclusao-texto');
        elBox.classList.remove('dentro', 'fora');

        if (ctx.faltamDados || !Number.isFinite(ctx.novoCG) || !Number.isFinite(ctx.novoPB)) {
            elTexto.textContent =
                'Preencha o Peso Básico e o Momento anteriores (e adicione itens, ' +
                'se houver) para gerar a conclusão.';
            return;
        }

        const cgFmt = formatarBR(ctx.novoCG, 2);
        const pbFmt = formatarBR(ctx.novoPB, 2);
        const baseInicio =
            'Efetuado recálculo do Peso e Balanceamento da aeronave após a ' +
            'instalação/remoção de equipamentos conforme descrito na tabela acima. ' +
            'Foi verificado que o CG resultante de ';

        // Sem envelope definido
        if (!ctx.envelopesValidos) {
            elBox.classList.add('fora');
            elTexto.innerHTML =
                baseInicio + `<span class="destaque">${cgFmt} pol</span>. ` +
                'Nenhum envelope de CG foi configurado — preencha pelo menos uma ' +
                'faixa em "Limites operacionais do POH" para validar o resultado.';
            return;
        }

        // Excede todos os envelopes
        if (!ctx.envelopeAplicado) {
            elBox.classList.add('fora');
            elTexto.innerHTML =
                baseInicio + `<span class="destaque">${cgFmt} pol</span>. ` +
                `<strong>O novo Peso Básico de ${pbFmt} lb excede todas as ` +
                'faixas de peso definidas no envelope do POH.</strong> ' +
                '<strong>A aeronave NÃO está apta ao voo</strong> nas condições atuais.';
            return;
        }

        const env = ctx.envelopeAplicado;
        const minFmt   = formatarBR(env.cgMin, 1);
        const maxFmt   = formatarBR(env.cgMax, 1);
        const faixaFmt = formatarBR(env.pesoAte, 0);
        const faixa    = `${faixaFmt} lb or less`;

        const cgDentro     = ctx.novoCG >= env.cgMin && ctx.novoCG <= env.cgMax;
        const pesoExcedido = Number.isFinite(ctx.mtow) && ctx.novoPB > ctx.mtow;

        if (cgDentro && !pesoExcedido) {
            elBox.classList.add('dentro');
            elTexto.innerHTML =
                baseInicio + `<span class="destaque">${cgFmt} pol</span> ` +
                'permanece dentro dos limites operacionais estabelecidos pelo POH ' +
                `(${faixa}: ${minFmt} to ${maxFmt} pol).`;
            return;
        }

        // Fora dos limites
        elBox.classList.add('fora');
        let frase = baseInicio + `<span class="destaque">${cgFmt} pol</span> `;

        if (!cgDentro) {
            frase += '<strong>NÃO está dentro</strong> dos limites operacionais ' +
                     `estabelecidos pelo POH (${faixa}: ${minFmt} to ${maxFmt} pol). `;
        } else {
            frase += `permanece dentro dos limites de CG (${faixa}: ${minFmt} to ${maxFmt} pol), porém `;
        }

        frase += '<strong>a aeronave NÃO está apta ao voo</strong> nas condições atuais.';

        if (pesoExcedido) {
            frase += ` Adicionalmente, o novo Peso Básico (${pbFmt} lb) excede o ` +
                     `peso máximo de pouso/decolagem (${formatarBR(ctx.mtow, 0)} lb).`;
        }

        elTexto.innerHTML = frase;
    }

    // ---------------------------------------------------------------------
    // Persistência (localStorage + JSON)
    // ---------------------------------------------------------------------

    function coletarDados() {
        const dados = { campos: {}, itensRemovidos: [], itensInstalados: [], envelopes: [] };

        CAMPOS_SIMPLES.forEach((id) => {
            const el = document.getElementById(id);
            if (el) dados.campos[id] = el.value;
        });

        function coletarTabelaItens(tbody) {
            const itens = [];
            tbody.querySelectorAll('tr.linha-item').forEach((tr) => {
                const inputs = tr.querySelectorAll('input');
                itens.push({
                    descricao: inputs[0].value,
                    peso: inputs[1].value,
                    braco: inputs[2].value
                });
            });
            return itens;
        }
        dados.itensRemovidos  = coletarTabelaItens(tbodyRemovidos);
        dados.itensInstalados = coletarTabelaItens(tbodyInstalados);

        tbodyEnvelopes.querySelectorAll('tr.envelope-row').forEach((tr) => {
            const inputs = tr.querySelectorAll('input');
            dados.envelopes.push({
                pesoAte: inputs[0].value,
                cgMin:   inputs[1].value,
                cgMax:   inputs[2].value
            });
        });

        return dados;
    }

    function aplicarDados(dados) {
        if (!dados || typeof dados !== 'object') return;

        if (dados.campos) {
            CAMPOS_SIMPLES.forEach((id) => {
                const el = document.getElementById(id);
                if (el && dados.campos[id] !== undefined) el.value = dados.campos[id];
            });
        }

        // Itens
        tbodyRemovidos.querySelectorAll('tr.linha-item').forEach(tr => tr.remove());
        tbodyInstalados.querySelectorAll('tr.linha-item').forEach(tr => tr.remove());
        const remov = Array.isArray(dados.itensRemovidos)  ? dados.itensRemovidos  : [];
        const inst  = Array.isArray(dados.itensInstalados) ? dados.itensInstalados : [];
        remov.forEach((item) => adicionarLinha(tbodyRemovidos, item));
        inst.forEach((item)  => adicionarLinha(tbodyInstalados, item));
        if (tbodyRemovidos.querySelectorAll('tr.linha-item').length === 0)  adicionarLinha(tbodyRemovidos);
        if (tbodyInstalados.querySelectorAll('tr.linha-item').length === 0) adicionarLinha(tbodyInstalados);

        // Envelopes — limpa e repopula
        tbodyEnvelopes.querySelectorAll('tr.envelope-row').forEach(tr => tr.remove());
        let envelopes = Array.isArray(dados.envelopes) ? dados.envelopes : null;

        // Migração: dados antigos com cg-min / cg-max em campos planos
        if ((!envelopes || envelopes.length === 0) && dados.campos) {
            const cgMinAntigo = dados.campos['cg-min'];
            const cgMaxAntigo = dados.campos['cg-max'];
            const pesoMaxAntigo = dados.campos['peso-max'] || '3000';
            const pohObsAntigo  = dados.campos['poh-obs'] || '';
            if (cgMinAntigo || cgMaxAntigo) {
                // Tenta extrair o "peso até" da string poh-obs (ex.: "3000 lb or less")
                let pesoAte = pesoMaxAntigo;
                const m = /([\d.,]+)\s*lb/i.exec(pohObsAntigo);
                if (m) pesoAte = m[1];
                envelopes = [{
                    pesoAte: pesoAte,
                    cgMin: cgMinAntigo || '',
                    cgMax: cgMaxAntigo || ''
                }];
            }
        }

        if (!envelopes || envelopes.length === 0) envelopes = ENVELOPES_DEFAULT.slice();
        envelopes.forEach((env) => adicionarEnvelope(env));
    }

    function salvarLocal() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(coletarDados()));
        } catch (err) { console.warn('Falha ao salvar:', err); }
    }

    function restaurarLocal() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return false;
            aplicarDados(JSON.parse(raw));
            return true;
        } catch (err) {
            console.warn('Falha ao restaurar:', err);
            return false;
        }
    }

    function exportarJSON() {
        const dados = coletarDados();
        const json = JSON.stringify(dados, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const nomeBase = (dados.campos['matricula'] || 'ficha').trim().replace(/[^\w\-]+/g, '_');
        a.href = url;
        a.download = `peso-balanceamento-${nomeBase}-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function importarJSON(arquivo) {
        const reader = new FileReader();
        reader.onload = function (ev) {
            try {
                aplicarDados(JSON.parse(ev.target.result));
                sincronizarEspelhos();
                recalcular();
                salvarLocal();
            } catch (err) {
                alert('Arquivo JSON inválido. Verifique o conteúdo e tente novamente.');
                console.error(err);
            }
        };
        reader.readAsText(arquivo);
    }

    // ---------------------------------------------------------------------
    // Espelhamento de campos
    // ---------------------------------------------------------------------

    function sincronizarEspelhos() {
        ESPELHOS.forEach(([idA, idB]) => {
            const a = document.getElementById(idA);
            const b = document.getElementById(idB);
            if (!a || !b) return;
            if (a.value && a.value !== b.value) b.value = a.value;
            else if (b.value && !a.value) a.value = b.value;
        });
    }

    function instalarEspelhos() {
        ESPELHOS.forEach(([idA, idB]) => {
            const a = document.getElementById(idA);
            const b = document.getElementById(idB);
            if (!a || !b) return;
            a.addEventListener('input', () => { if (b.value !== a.value) b.value = a.value; });
            b.addEventListener('input', () => { if (a.value !== b.value) a.value = b.value; });
        });
    }

    // ---------------------------------------------------------------------
    // Inicialização
    // ---------------------------------------------------------------------

    function inicializar() {
        document.getElementById('data-recalculo').value = new Date().toISOString().slice(0, 10);

        const restaurado = restaurarLocal();
        if (!restaurado) {
            adicionarLinha(tbodyRemovidos);
            adicionarLinha(tbodyInstalados);
            ENVELOPES_DEFAULT.forEach((env) => adicionarEnvelope(env));
        }

        document.querySelector('main.ficha').addEventListener('input', () => {
            recalcular();
            salvarLocal();
        });

        instalarEspelhos();
        sincronizarEspelhos();

        document.getElementById('btn-add-removido').addEventListener('click', () => {
            const tr = adicionarLinha(tbodyRemovidos);
            tr.querySelector('input').focus();
            recalcular(); salvarLocal();
        });
        document.getElementById('btn-add-instalado').addEventListener('click', () => {
            const tr = adicionarLinha(tbodyInstalados);
            tr.querySelector('input').focus();
            recalcular(); salvarLocal();
        });
        document.getElementById('btn-add-envelope').addEventListener('click', () => {
            const tr = adicionarEnvelope({});
            tr.querySelector('input').focus();
            recalcular(); salvarLocal();
        });

        document.getElementById('btn-imprimir').addEventListener('click', () => window.print());
        document.getElementById('btn-exportar').addEventListener('click', exportarJSON);

        const inputImportar = document.getElementById('input-importar');
        document.getElementById('btn-importar').addEventListener('click', () => {
            inputImportar.value = '';
            inputImportar.click();
        });
        inputImportar.addEventListener('change', (e) => {
            const arquivo = e.target.files && e.target.files[0];
            if (arquivo) importarJSON(arquivo);
        });

        document.getElementById('btn-limpar').addEventListener('click', () => {
            const ok = confirm(
                'Tem certeza que deseja apagar todos os dados da ficha?\n' +
                'Esta ação não pode ser desfeita.'
            );
            if (!ok) return;
            try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* noop */ }

            CAMPOS_SIMPLES.forEach((id) => {
                const el = document.getElementById(id);
                if (!el) return;
                if (id === 'peso-max')         el.value = '3800';
                else if (id === 'configuracao') el.value = '06 (SEIS) ASSENTOS';
                else if (id === 'data-recalculo') el.value = new Date().toISOString().slice(0, 10);
                else if (id === 'empresa-info') el.value = 'SD AVIONICS LTDA - COM 199012-07/ANAC';
                else el.value = '';
            });

            tbodyRemovidos.querySelectorAll('tr.linha-item').forEach(tr => tr.remove());
            tbodyInstalados.querySelectorAll('tr.linha-item').forEach(tr => tr.remove());
            tbodyEnvelopes.querySelectorAll('tr.envelope-row').forEach(tr => tr.remove());
            adicionarLinha(tbodyRemovidos);
            adicionarLinha(tbodyInstalados);
            ENVELOPES_DEFAULT.forEach((env) => adicionarEnvelope(env));

            recalcular();
        });

        // matrícula/modelo/configuração ficam fora de .ficha — listener separado
        ['matricula', 'modelo', 'configuracao'].forEach(id => {
            const el = document.getElementById(id);
            if (el && !el.closest('main.ficha')) {
                el.addEventListener('input', () => {
                    recalcular();
                    salvarLocal();
                });
            }
        });

        recalcular();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', inicializar);
    } else {
        inicializar();
    }

    // ---------------------------------------------------------------------
    // Substituição de inputs por texto durante a impressão
    // ---------------------------------------------------------------------
    // Mesmo com border:none, appearance:none e !important, o Chrome
    // renderiza form controls com um "frame interno" no print engine que
    // afeta a forma como as bordas da célula aparecem (linhas com input
    // ficam com borda visivelmente mais fina que linhas com texto puro).
    // A solução definitiva é trocar os inputs por <span> de texto antes
    // de imprimir e restaurar depois.

    function prepararImpressao() {
        // Limpa qualquer resíduo de uma impressão anterior interrompida
        limparImpressao();

        document.querySelectorAll('.ficha input').forEach((input) => {
            const span = document.createElement('span');
            span.className = 'print-text-replacement';

            let valor = input.value;
            if (input.type === 'date' && valor) {
                valor = formatarDataBR(valor);
            }
            span.textContent = valor || '';

            input.classList.add('hidden-for-print');
            input.parentNode.insertBefore(span, input.nextSibling);
        });
    }

    function limparImpressao() {
        document.querySelectorAll('.print-text-replacement').forEach(s => s.remove());
        document.querySelectorAll('.hidden-for-print').forEach((el) => {
            el.classList.remove('hidden-for-print');
        });
    }

    window.addEventListener('beforeprint', prepararImpressao);
    window.addEventListener('afterprint', limparImpressao);

})();
