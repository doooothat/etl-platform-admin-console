const STORAGE_KEY = "etl-platform-status-console";
const STATE_VERSION = 4;

const defaults = {
  version: STATE_VERSION,
  settings: {
    context: "orbstack",
    environment: "local",
    validation: "smoke",
    autosave: true,
    savedAt: null
  },
  components: [
    {
      id: "keda",
      name: "KEDA",
      group: "Autoscaling",
      stage: "Stage 0",
      stageName: "Autoscaler",
      order: 1,
      namespace: "keda",
      status: "unknown",
      enabled: false,
      url: "",
      note: "Spark와 플랫폼 워크로드의 autoscaling CRD 기반을 준비합니다."
    },
    {
      id: "minio",
      name: "MinIO",
      group: "Storage",
      stage: "Stage 1",
      stageName: "Object Storage",
      order: 2,
      namespace: "minio",
      status: "unknown",
      enabled: false,
      url: "http://localhost:9001",
      note: "Iceberg warehouse와 테스트 버킷을 제공합니다."
    },
    {
      id: "kafka",
      name: "Kafka UI",
      group: "Streaming",
      stage: "Stage 1.5",
      stageName: "Streaming Backbone",
      order: 3,
      namespace: "kafka",
      status: "unknown",
      enabled: false,
      url: "http://localhost:9080",
      note: "Vector가 수집한 Kubernetes 로그 토픽을 확인합니다."
    },
    {
      id: "vector",
      name: "Vector",
      group: "Log Shipping",
      stage: "Stage 1.6",
      stageName: "Log Collection",
      order: 4,
      namespace: "vector",
      status: "unknown",
      enabled: false,
      url: "",
      note: "Kubernetes 로그를 Kafka 토픽으로 전달합니다."
    },
    {
      id: "nessie",
      name: "Nessie",
      group: "Catalog",
      stage: "Stage 2",
      stageName: "Catalog and Operators",
      order: 5,
      namespace: "nessie",
      status: "unknown",
      enabled: false,
      url: "",
      note: "Nessie REST catalog와 브랜치 기반 테이블 메타데이터를 관리합니다."
    },
    {
      id: "spark",
      name: "Spark Operator",
      group: "Batch",
      stage: "Stage 2",
      stageName: "Catalog and Operators",
      order: 6,
      namespace: "spark",
      status: "unknown",
      enabled: false,
      url: "",
      note: "SparkApplication과 Thrift Server 런타임을 관리합니다."
    },
    {
      id: "hive-metastore",
      name: "Hive Metastore",
      group: "Catalog",
      stage: "Stage 2.5",
      stageName: "Shared Metastore",
      order: 7,
      namespace: "hive-metastore",
      status: "unknown",
      enabled: false,
      url: "",
      note: "Trino view store와 HMS-backed Iceberg 실험에 사용됩니다."
    },
    {
      id: "trino",
      name: "Trino",
      group: "Query",
      stage: "Stage 3",
      stageName: "Query Runtime",
      order: 8,
      namespace: "trino",
      status: "unknown",
      enabled: false,
      url: "http://localhost:18080",
      note: "Iceberg, Hive, HMS 카탈로그 쿼리 진입점입니다."
    },
    {
      id: "spark-thrift",
      name: "Spark Thrift Server",
      group: "Query",
      stage: "Stage 3",
      stageName: "Query Runtime",
      order: 9,
      namespace: "spark",
      status: "unknown",
      enabled: false,
      url: "",
      note: "Spark SQL 공유 쿼리 런타임과 샘플 Iceberg 데이터 경로를 확인합니다."
    },
    {
      id: "flink",
      name: "Flink",
      group: "Streaming",
      stage: "Stage 3.6",
      stageName: "Streaming Bridge",
      order: 10,
      namespace: "flink",
      status: "unknown",
      enabled: false,
      url: "http://localhost:8081",
      note: "Kafka 로그를 Iceberg bronze 테이블로 적재합니다."
    },
    {
      id: "airflow",
      name: "Airflow",
      group: "Orchestration",
      stage: "Stage 4",
      stageName: "Applications",
      order: 11,
      namespace: "airflow",
      status: "unknown",
      enabled: false,
      url: "http://localhost:8080",
      note: "DAG 실행과 작업 재시도 상태를 확인합니다."
    },
    {
      id: "superset",
      name: "Superset",
      group: "Analytics",
      stage: "Stage 4",
      stageName: "Applications",
      order: 12,
      namespace: "superset",
      status: "unknown",
      enabled: false,
      url: "http://localhost:8088",
      note: "BI 대시보드와 Trino 연결을 확인합니다."
    },
    {
      id: "sample-data",
      name: "Sample Data Links",
      group: "Data Integration",
      stage: "Stage 5",
      stageName: "Data Integration",
      order: 13,
      namespace: "airflow",
      status: "unknown",
      enabled: false,
      url: "",
      note: "init_data.sh 기반 샘플 데이터와 DB 연결 상태를 추적합니다."
    },
    {
      id: "monitoring",
      name: "Grafana",
      group: "Monitoring",
      stage: "Stage 6",
      stageName: "Observability",
      order: 14,
      namespace: "monitoring",
      status: "unknown",
      enabled: false,
      url: "http://localhost:3000",
      note: "Prometheus/Grafana 스택은 필요할 때만 올립니다."
    }
  ]
};

let state = loadState();
let activeFilter = "all";
let selectedComponentId = null;
let selectedPods = [];

const elements = {
  list: document.querySelector("#componentList"),
  template: document.querySelector("#componentTemplate"),
  enabledCount: document.querySelector("#enabledCount"),
  healthyCount: document.querySelector("#healthyCount"),
  attentionCount: document.querySelector("#attentionCount"),
  savedAt: document.querySelector("#savedAt"),
  searchInput: document.querySelector("#searchInput"),
  contextInput: document.querySelector("#contextInput"),
  environmentSelect: document.querySelector("#environmentSelect"),
  validationSelect: document.querySelector("#validationSelect"),
  autosaveToggle: document.querySelector("#autosaveToggle"),
  dependencyNotice: document.querySelector("#dependencyNotice"),
  resetButton: document.querySelector("#resetButton"),
  exportButton: document.querySelector("#exportButton"),
  tabs: document.querySelectorAll(".tab"),
  panels: document.querySelectorAll(".tab-panel")
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadState() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    return clone(defaults);
  }

  try {
    const parsed = JSON.parse(saved);
    if (parsed.version !== STATE_VERSION) {
      return clone(defaults);
    }

    return {
      version: STATE_VERSION,
      settings: { ...defaults.settings, ...parsed.settings },
      components: defaults.components.map((component) => ({
        ...component,
        ...(parsed.components || []).find((item) => item.id === component.id)
      }))
    };
  } catch {
    return clone(defaults);
  }
}

function persist() {
  state.settings.savedAt = new Date().toISOString();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function saveIfNeeded() {
  if (state.settings.autosave) {
    persist();
  }
  render();
}

function formatSavedAt(value) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

function getComponent(id) {
  return state.components.find((component) => component.id === id);
}

function getVisibleComponents() {
  const query = elements.searchInput.value.trim().toLowerCase();

  return state.components.filter((component) => {
    const matchesQuery = [component.name, component.group, component.namespace, component.status]
      .join(" ")
      .toLowerCase()
      .includes(query);
    const matchesFilter =
      activeFilter === "all" ||
      (activeFilter === "enabled" && component.status === "healthy") ||
      (activeFilter === "attention" && component.status !== "healthy");

    return matchesQuery && matchesFilter;
  }).sort((left, right) => left.order - right.order || left.name.localeCompare(right.name));
}

function updateSummary() {
  const healthy = state.components.filter((component) => component.status === "healthy").length;
  const attention = state.components.filter((component) => component.status !== "healthy").length;

  elements.enabledCount.textContent = `${healthy}/${state.components.length}`;
  elements.healthyCount.textContent = healthy;
  elements.attentionCount.textContent = attention;
  elements.savedAt.textContent = formatSavedAt(state.settings.savedAt);
}

function updateDependencyNotice() {
  const byId = Object.fromEntries(state.components.map((component) => [component.id, component]));
  const warnings = [];

  if (byId.nessie.enabled && (!byId.minio.enabled || byId.minio.status === "offline")) {
    warnings.push("Nessie는 MinIO가 활성 상태여야 안정적으로 동작합니다.");
  }
  if (byId.trino.enabled && (!byId.nessie.enabled || !byId["hive-metastore"].enabled)) {
    warnings.push("Trino는 Nessie 또는 Hive Metastore 비활성 상태에서 카탈로그 기능이 제한됩니다.");
  }
  if (byId.flink.enabled && (!byId.kafka.enabled || !byId.minio.enabled)) {
    warnings.push("Flink streaming bridge는 Kafka와 MinIO가 필요합니다.");
  }

  elements.dependencyNotice.textContent = warnings.length ? warnings.join(" ") : "의존성 경고 없음";
  elements.dependencyNotice.classList.toggle("warn", warnings.length > 0);
}

function apiBase() {
  return `${window.location.origin}/api/components`;
}

function canUseApi() {
  return window.location.protocol === "http:" || window.location.protocol === "https:";
}

function detailElements(item) {
  return {
    inline: item.querySelector(".inline-detail"),
    stage: item.querySelector(".detail-stage"),
    title: item.querySelector(".detail-title"),
    note: item.querySelector(".detail-note"),
    namespace: item.querySelector(".detail-namespace"),
    podCount: item.querySelector(".detail-pod-count"),
    readyCount: item.querySelector(".detail-ready-count"),
    status: item.querySelector(".detail-status"),
    podSelect: item.querySelector(".pod-select"),
    podTableBody: item.querySelector(".pod-table-body"),
    logOutput: item.querySelector(".log-output")
  };
}

function setLog(item, message) {
  detailElements(item).logOutput.textContent = message;
}

function setItemBusy(item, busy) {
  item.querySelectorAll("button, input, select").forEach((control) => {
    control.disabled = busy;
  });
}

function setDetailLoading(item, component, message) {
  const detail = detailElements(item);
  detail.inline.hidden = false;
  detail.stage.textContent = `${component.stage} · ${component.group}`;
  detail.title.textContent = component.name;
  detail.note.textContent = component.note;
  detail.namespace.textContent = component.namespace;
  detail.podCount.textContent = "-";
  detail.readyCount.textContent = "-";
  detail.status.textContent = "loading";
  detail.podSelect.replaceChildren();
  detail.podTableBody.replaceChildren();
  setLog(item, message);
}

function renderPodOptions(item, pods) {
  const { podSelect } = detailElements(item);
  podSelect.replaceChildren();
  pods.forEach((pod) => {
    const option = document.createElement("option");
    option.value = pod.name;
    option.textContent = pod.name;
    podSelect.append(option);
  });
}

function renderPodTable(item, pods) {
  const { podTableBody } = detailElements(item);
  podTableBody.replaceChildren();
  if (!pods.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 4;
    cell.textContent = "조회된 Pod가 없습니다.";
    row.append(cell);
    podTableBody.append(row);
    return;
  }

  pods.forEach((pod) => {
    const row = document.createElement("tr");
    [pod.name, pod.phase, pod.ready, pod.restarts].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    });
    podTableBody.append(row);
  });
}

function updateComponentStatus(componentId, status) {
  const component = getComponent(componentId);
  if (!component || !status) {
    return;
  }
  component.status = status;
  if (state.settings.autosave) {
    persist();
  }
  updateSummary();
  updateDependencyNotice();
}

function updateRowStatus(componentId, status) {
  const row = document.querySelector(`.component-row[data-component-id="${componentId}"]`);
  if (!row) {
    return;
  }
  const pill = row.querySelector(".status-pill");
  pill.textContent = status;
  pill.className = `status-pill has-tooltip ${status}`;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Request failed: ${response.status}`);
  }
  return payload;
}

async function loadComponentStatus(item, component) {
  if (!canUseApi()) {
    throw new Error("로컬 API 서버가 필요합니다. python3 server.py로 실행하세요.");
  }

  const params = new URLSearchParams({
    namespace: component.namespace,
    context: state.settings.context
  });
  const payload = await fetchJson(`${apiBase()}/${component.id}/status?${params}`);
  selectedPods = payload.pods || [];

  const detail = detailElements(item);
  detail.podCount.textContent = selectedPods.length;
  detail.readyCount.textContent = selectedPods.filter((pod) => pod.phase === "Running" && pod.ready.split("/")[0] === pod.ready.split("/").at(-1)).length;
  detail.status.textContent = payload.status || "-";
  renderPodOptions(item, selectedPods);
  renderPodTable(item, selectedPods);
  updateComponentStatus(component.id, payload.status);
  updateRowStatus(component.id, payload.status || component.status);
  return payload;
}

async function measureComponentStatus(component) {
  updateRowStatus(component.id, "checking");
  try {
    const params = new URLSearchParams({
      namespace: component.namespace,
      context: state.settings.context
    });
    const payload = await fetchJson(`${apiBase()}/${component.id}/status?${params}`);
    updateComponentStatus(component.id, payload.status || "unknown");
    updateRowStatus(component.id, payload.status || "unknown");
  } catch {
    updateComponentStatus(component.id, "unknown");
    updateRowStatus(component.id, "unknown");
  }
}

async function measureAllStatuses() {
  if (!canUseApi()) {
    return;
  }
  await Promise.all(state.components.map((component) => measureComponentStatus(component)));
}

async function loadComponentLogs(item, component) {
  const detail = detailElements(item);
  const pod = detail.podSelect.value || selectedPods[0]?.name;
  if (!pod) {
    setLog(item, "로그를 조회할 Pod가 없습니다.");
    return;
  }

  const params = new URLSearchParams({
    namespace: component.namespace,
    context: state.settings.context,
    pod,
    tail: "180"
  });
  const payload = await fetchJson(`${apiBase()}/${component.id}/logs?${params}`);
  setLog(item, payload.logs || "최근 로그가 비어 있습니다.");
}

async function runComponentCommand(item, component, command) {
  if (command === "stop") {
    const ok = window.confirm(`${component.name}을(를) 중지합니다. 이 프로젝트의 stop 명령은 해당 namespace의 PVC 정리를 포함할 수 있습니다. 계속할까요?`);
    if (!ok) {
      return null;
    }
  }

  setItemBusy(item, true);
  setLog(item, `${component.name} ${command} 실행 중입니다...`);

  try {
    const payload = await fetchJson(`${apiBase()}/${component.id}/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command })
    });
    setLog(item, payload.output || `${command} 명령이 완료됐습니다.`);
    await loadComponentStatus(item, component);
    return payload;
  } finally {
    setItemBusy(item, false);
  }
}

async function openComponentDetail(item, component, options = {}) {
  if (!options.forceOpen && selectedComponentId === component.id && !item.querySelector(".inline-detail").hidden) {
    closeComponentDetail(item);
    return;
  }

  selectedComponentId = component.id;
  document.querySelectorAll(".component-row").forEach((row) => {
    row.classList.toggle("is-selected", row.dataset.componentId === component.id);
  });
  document.querySelectorAll(".inline-detail").forEach((detail) => {
    detail.hidden = detail.closest(".component-item") !== item;
  });

  setDetailLoading(item, component, options.skipInitialLoad ? "명령 실행 준비 중입니다..." : "상태를 조회하는 중입니다...");

  if (options.skipInitialLoad) {
    return;
  }

  try {
    const status = await loadComponentStatus(item, component);
    if ((status.pods || []).length) {
      setLog(item, "최근 로그를 조회하는 중입니다...");
      await loadComponentLogs(item, component);
    } else {
      setLog(item, "조회된 Pod가 없어 로그를 읽지 않았습니다.");
    }
  } catch (error) {
    detailElements(item).status.textContent = "error";
    setLog(item, error.message);
  }
}

function closeComponentDetail(item) {
  selectedComponentId = null;
  selectedPods = [];
  item.querySelector(".inline-detail").hidden = true;
  item.querySelector(".component-row").classList.remove("is-selected");
}

function renderComponent(component) {
  const item = elements.template.content.firstElementChild.cloneNode(true);
  const row = item.querySelector(".component-row");
  const title = item.querySelector("h3");
  const group = item.querySelector(".component-group");
  const namespace = item.querySelector(".namespace-input");
  const pill = item.querySelector(".status-pill");
  const link = item.querySelector(".component-link");
  const identity = item.querySelector(".component-identity");
  const namespaceControl = item.querySelector(".namespace-control");

  row.dataset.componentId = component.id;
  row.setAttribute("role", "button");
  row.setAttribute("tabindex", "0");
  row.setAttribute("aria-label", `${component.name} 상세 상태와 로그 열기`);
  row.classList.toggle("is-selected", selectedComponentId === component.id);
  title.textContent = component.name;
  group.textContent = component.group;
  identity.dataset.tooltip = component.note;
  identity.setAttribute("aria-label", `${component.name}: ${component.note}`);
  namespace.value = component.namespace;
  namespace.setAttribute("aria-label", `${component.name} namespace`);
  pill.textContent = component.status;
  pill.className = `status-pill has-tooltip ${component.status}`;
  pill.dataset.tooltip = `${component.name}의 현재 상태값입니다. 서버가 kubectl get pods 결과로 측정합니다.`;
  namespaceControl.dataset.tooltip = `${component.name}이 배치되거나 추적되는 Kubernetes namespace입니다.`;
  item.querySelector(".inline-detail").hidden = selectedComponentId !== component.id;

  if (component.url) {
    link.href = component.url;
    link.textContent = component.url.replace("http://", "");
    link.dataset.tooltip = `${component.name} 로컬 UI를 새 탭으로 엽니다.`;
    link.setAttribute("aria-label", `${component.name} 로컬 UI 열기`);
  } else {
    link.remove();
  }

  row.classList.toggle("is-disabled", component.status !== "healthy");
  namespace.addEventListener("input", () => {
    component.namespace = namespace.value;
    saveIfNeeded();
  });
  row.addEventListener("click", (event) => {
    if (event.target.closest("a, button, input, select, label")) {
      return;
    }
    openComponentDetail(item, component);
  });
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openComponentDetail(item, component);
    }
  });
  item.querySelector(".refresh-status").addEventListener("click", async () => {
    setLog(item, "상태를 다시 조회하는 중입니다...");
    try {
      await loadComponentStatus(item, component);
      setLog(item, "상태 조회가 완료됐습니다. 로그 조회 버튼으로 최근 로그를 다시 읽을 수 있습니다.");
    } catch (error) {
      detailElements(item).status.textContent = "error";
      setLog(item, error.message);
    }
  });
  item.querySelector(".start-component").addEventListener("click", async () => {
    updateSummary();
    try {
      await runComponentCommand(item, component, "start");
    } catch (error) {
      setLog(item, error.message);
    }
  });
  item.querySelector(".stop-component").addEventListener("click", async () => {
    try {
      const payload = await runComponentCommand(item, component, "stop");
      if (payload) {
        updateSummary();
      }
    } catch (error) {
      setLog(item, error.message);
    }
  });
  item.querySelector(".refresh-logs").addEventListener("click", async () => {
    setLog(item, "최근 로그를 조회하는 중입니다...");
    try {
      await loadComponentLogs(item, component);
    } catch (error) {
      setLog(item, error.message);
    }
  });
  item.querySelector(".pod-select").addEventListener("change", async () => {
    setLog(item, "선택한 Pod 로그를 조회하는 중입니다...");
    try {
      await loadComponentLogs(item, component);
    } catch (error) {
      setLog(item, error.message);
    }
  });
  item.querySelector(".detail-close").addEventListener("click", () => {
    closeComponentDetail(item);
  });

  return item;
}

function renderList() {
  const visible = getVisibleComponents();
  elements.list.replaceChildren();

  if (!visible.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "조건에 맞는 컴포넌트가 없습니다.";
    elements.list.append(empty);
    return;
  }

  const stages = new Map();
  visible.forEach((component) => {
    const key = `${component.stage} ${component.stageName}`;
    if (!stages.has(key)) {
      stages.set(key, []);
    }
    stages.get(key).push(component);
  });

  stages.forEach((components, title) => {
    const section = document.createElement("section");
    section.className = "stage-section";

    const heading = document.createElement("div");
    heading.className = "stage-heading";

    const headingTitle = document.createElement("h2");
    headingTitle.textContent = title;

    const count = document.createElement("span");
    count.textContent = `${components.length} components`;

    const grid = document.createElement("div");
    grid.className = "component-list";

    components.forEach((component) => {
      grid.append(renderComponent(component));
    });

    heading.append(headingTitle, count);
    section.append(heading, grid);
    elements.list.append(section);
  });
}

function renderSettings() {
  elements.contextInput.value = state.settings.context;
  elements.environmentSelect.value = state.settings.environment;
  elements.validationSelect.value = state.settings.validation;
  elements.autosaveToggle.checked = state.settings.autosave;
}

function render() {
  updateSummary();
  updateDependencyNotice();
  renderList();
}

function bindSettings() {
  elements.contextInput.addEventListener("input", () => {
    state.settings.context = elements.contextInput.value;
    saveIfNeeded();
  });
  elements.environmentSelect.addEventListener("change", () => {
    state.settings.environment = elements.environmentSelect.value;
    saveIfNeeded();
  });
  elements.validationSelect.addEventListener("change", () => {
    state.settings.validation = elements.validationSelect.value;
    saveIfNeeded();
  });
  elements.autosaveToggle.addEventListener("change", () => {
    state.settings.autosave = elements.autosaveToggle.checked;
    if (state.settings.autosave) {
      persist();
    }
    render();
  });
}

function bindFilters() {
  elements.searchInput.addEventListener("input", renderList);
  document.querySelectorAll(".segment").forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.filter;
      document.querySelectorAll(".segment").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
      renderList();
    });
  });
}

function bindTabs() {
  elements.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;

      elements.tabs.forEach((item) => {
        const active = item === tab;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
      });

      elements.panels.forEach((panel) => {
        panel.classList.toggle("active", panel.dataset.panel === target);
      });
    });
  });
}

function bindActions() {
  elements.resetButton.addEventListener("click", () => {
    state = clone(defaults);
    selectedComponentId = null;
    selectedPods = [];
    persist();
    renderSettings();
    render();
  });

  elements.exportButton.addEventListener("click", async () => {
    const payload = JSON.stringify(state, null, 2);
    await navigator.clipboard.writeText(payload);
    elements.exportButton.textContent = "✓";
    setTimeout(() => {
      elements.exportButton.textContent = "⇩";
    }, 1200);
  });
}

renderSettings();
bindTabs();
bindSettings();
bindFilters();
bindActions();
render();
measureAllStatuses();
