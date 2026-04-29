# Calculadora de Peso e Balanceamento de Aeronave

Aplicação web (HTML + CSS + JavaScript puro, sem dependências) que replica
digitalmente uma **ficha de recálculo de peso e balanceamento** usada na
aviação geral brasileira.

Referência técnica: **AC 43.13-1B, Chapter 10, Section 2 — Weighing
Procedures**.

A ferramenta permite registrar a remoção e instalação de equipamentos em
uma aeronave e calcula automaticamente o **novo Peso Básico (PB)**,
**Momento** e **Centro de Gravidade (CG)**, validando o resultado contra os
limites do POH.

> ⚠️ **Aviso:** ferramenta de apoio. Os valores devem ser conferidos por
> mecânico habilitado antes do voo.

---

## Como executar

Não há build nem dependências. Basta abrir o arquivo `index.html` em qualquer
navegador moderno (Chrome, Firefox, Edge, Safari):

```text
calc-balance/
├── index.html      ← abra este arquivo
├── styles.css
├── script.js
└── README.md
```

Para servir localmente (opcional, evita restrições de file:// em alguns
navegadores):

```bash
# Python 3
python -m http.server 8080

# Node (npx)
npx serve .
```

Depois acesse <http://localhost:8080>.

---

## Funcionalidades

- **Layout idêntico à ficha física**: tabela única em quatro blocos
  (Anterior · Removidos · Instalados · Novo P&B) com cabeçalho da empresa,
  observações numeradas e texto narrativo de conclusão.
- **Envelope de CG por faixa de peso**: o POH pode definir múltiplas
  faixas (ex.: até 3.000 lb usa 37,0–53,8"; até 3.800 lb usa 42,5–53,0").
  A calculadora seleciona automaticamente a faixa aplicável conforme o
  novo Peso Básico — destacada em verde na tabela de envelopes.
- **Tabelas dinâmicas** de itens removidos e instalados (descrição, peso,
  braço, momento calculado, botão de remover linha em hover).
- **Recálculo em tempo real** a cada edição — não há botão "calcular".
- **Conclusão automática** em formato narrativo (igual ao da ficha
  oficial), em verde se dentro dos limites, em vermelho se fora ou se o
  novo PB ultrapassar o peso máximo de pouso/decolagem.
- **Espelhamento** do número da ficha anterior (mesmo número em dois
  lugares se mantém sincronizado).
- **Persistência automática** em `localStorage` enquanto o usuário edita.
- **Exportar / Importar JSON** para arquivar ou transferir fichas.
- **Imprimir / Salvar como PDF** com layout otimizado para A4 retrato em
  uma página (`window.print()` + CSS `@media print`).
- **Limpar tudo** com confirmação (restaura defaults Cessna 210L).
- **Tooltips** explicativos em cada label.
- Layout responsivo (desktop e tablet).

---

## Lógica matemática

Para cada item (removido ou instalado):

```
momento_item = peso_item × braço_item
```

Totais:

```
total_peso_removido      = Σ peso dos itens removidos
total_momento_removido   = Σ momento dos itens removidos
total_peso_instalado     = Σ peso dos itens instalados
total_momento_instalado  = Σ momento dos itens instalados
```

Diferenças (atenção ao sinal — positivo = acréscimo, negativo = redução):

```
diferenca_peso    = total_peso_instalado    − total_peso_removido
diferenca_momento = total_momento_instalado − total_momento_removido
```

Novo peso e balanceamento:

```
novo_PB      = PB_anterior     + diferenca_peso
novo_momento = momento_anterior + diferenca_momento
novo_CG      = novo_momento / novo_PB
```

Validação:

```
dentro_dos_limites = (cg_min ≤ novo_CG ≤ cg_max) E (novo_PB ≤ peso_max)
```

### Tratamento de casos especiais

- **PB anterior ausente ou ≤ 0** → bloqueia o cálculo e mostra aviso.
- **Novo PB ≤ 0** (mais itens removidos do que o avião pesa) → não calcula
  CG (evita divisão por zero) e exibe erro.
- **Campos com texto inválido** (ex.: letras em vez de número) → marcados
  visualmente em vermelho e ignorados na soma.
- **Novo CG fora do envelope** OU **novo PB acima do peso máximo** →
  mensagem em vermelho indicando que a aeronave NÃO está apta ao voo.

---

## Formato numérico

- Separador decimal **vírgula** (padrão pt-BR): a calculadora exibe
  `2320,26`, não `2320.26`.
- Aceita entrada com **vírgula OU ponto** (a conversão interna é
  transparente).
- Pesos e momentos exibidos com **2 casas decimais**; CG com **2 casas**.

---

## Atalhos

| Ação                              | Botão / Tecla            |
|-----------------------------------|--------------------------|
| Imprimir / salvar PDF             | `Ctrl + P` ou botão      |
| Adicionar item removido           | botão "+ Adicionar item removido" |
| Adicionar item instalado          | botão "+ Adicionar item instalado" |
| Remover linha                     | `✕` no fim da linha      |
| Limpar tudo                       | botão "Limpar Tudo"      |
| Exportar / importar ficha em JSON | botões no cabeçalho      |

---

## Caso de teste de referência

Valores a inserir para validar a implementação:

**Peso e balanceamento anterior**

| Campo            | Valor       |
|------------------|-------------|
| PB anterior      | `2323,2` lb |
| CG anterior      | `41,2` pol  |
| Momento anterior | `95642,7` lb·pol |

**Itens removidos (6 itens)**

| Descrição          | Peso (lb) | Braço (pol) | Momento (lb·pol) |
|--------------------|----------:|------------:|-----------------:|
| Controlador        | 2,8       | 13          | 36,40            |
| Servo Roll         | 2,9       | 42          | 121,80           |
| Servo Pitch        | 2,9       | 195         | 565,50           |
| Directional Gyro   | 2,6       | 14          | 36,40            |
| Vertical Speed     | 0,7       | 15          | 10,50            |
| Turn Coordinator   | 1,4       | 15          | 21,00            |
| **Total**          | **13,30** |             | **791,60**       |

**Itens instalados (8 itens)**

| Descrição | Peso (lb) | Braço (pol) | Momento (lb·pol) |
|-----------|----------:|------------:|-----------------:|
| GMC 507   | 0,82      | 14          | 11,48            |
| GSA 28    | 1,15      | 42          | 48,30            |
| GSA 28    | 1,15      | 195         | 224,25           |
| GSA 28    | 1,15      | 193         | 221,95           |
| GDU 460   | 4,81      | 15          | 72,15            |
| GSU 25D   | 0,68      | 18          | 12,24            |
| GTP-59    | 0,14      | 18          | 2,52             |
| GA-35     | 0,47      | 35          | 16,45            |
| **Total** | **10,37** |             | **609,34**       |

> Nota: somando os pesos com precisão completa, o total dos itens
> instalados é **10,37 lb** (não 10,36 — a ficha original parece ter um
> arredondamento). A calculadora usa o resultado matematicamente exato.

**Resultado esperado**

| Grandeza           | Valor calculado |
|--------------------|----------------:|
| Diferença de peso  | `10,37 − 13,30 = −2,93` lb |
| Diferença de momento | `609,34 − 791,60 = −182,26` lb·pol |
| **Novo PB**        | `2323,20 + (−2,93) = 2320,27 lb` |
| **Novo Momento**   | `95642,70 + (−182,26) = 95460,44 lb·pol` |
| **Novo CG**        | `95460,44 / 2320,27 ≈ 41,14 pol` |

**Conclusão esperada**

Aeronave de referência: **Cessna 210L PT-IYT**, S/N 210-59958, pesada em
27/11/2009 pela Birigui Manutenção de Aeronaves (D.A.C. 7709-2). O POH
define dois envelopes:

| Peso até | CG dianteiro | CG traseiro |
|---------:|-------------:|------------:|
| 3.000 lb | 37,0" | 53,8" |
| 3.800 lb | 42,5" | 53,0" |

MTOW (peso máximo de pouso/decolagem): **3.800 lb**.

Como o novo PB (~2.320 lb) está abaixo de 3.000 lb, a calculadora
seleciona automaticamente a primeira faixa (37,0–53,8). A linha do
envelope aplicado fica destacada em verde na tabela de limites.

> Efetuado recálculo do Peso e Balanceamento da aeronave após a
> instalação/remoção de equipamentos conforme descrito na tabela acima.
> Foi verificado que o CG resultante de **41,14 pol** permanece dentro
> dos limites operacionais estabelecidos pelo POH
> (3000 lb or less: 37,0 to 53,8 pol).

Se o novo PB resultasse, por exemplo, em 3.500 lb (entre 3.000 e 3.800),
a calculadora aplicaria automaticamente o envelope mais restritivo
(42,5–53,0) — e o mesmo CG de 41,14 cairia FORA do envelope, gerando
alerta vermelho.

Para aplicar a outra aeronave, basta editar/remover/adicionar faixas na
seção "Limites operacionais do POH".

---

## Estrutura de arquivos

| Arquivo      | Responsabilidade                                                      |
|--------------|------------------------------------------------------------------------|
| `index.html` | Estrutura semântica da ficha (8 seções + cabeçalho com ações)          |
| `styles.css` | Visual de ficha técnica + layout responsivo + CSS específico de impressão (`@media print`) |
| `script.js`  | Lógica de cálculo, manipulação de tabelas, persistência e exportação   |
| `README.md`  | Esta documentação                                                      |

O código JavaScript é organizado em blocos comentados:

1. Constantes e referências do DOM.
2. Utilitários numéricos (parser/formatter pt-BR).
3. Manipulação de linhas das tabelas dinâmicas.
4. Cálculo principal e atualização dos resultados.
5. Validação e mensagem de conclusão.
6. Persistência (localStorage + import/export JSON).
7. Inicialização e registro de eventos.

---

## Privacidade

Todos os dados ficam **somente no navegador** (em `localStorage` da
máquina do usuário). Nada é enviado para nenhum servidor.

Para apagar tudo: clique em **"Limpar Tudo"** ou limpe o armazenamento
local do site nas preferências do navegador.
