const baseAlertRecords = [
    {
        id: "ALT-2025-0520-0128",
        detectedAt: "2025-05-20 14:32:10",
        objectType: "Firearm-like Object",
        confidence: 89,
        source: "CAM 01 – Main Corridor",
        status: "Pending",
        statusKey: "pending",
        severity: "critical",
    },
    {
        id: "ALT-2025-0520-0127",
        detectedAt: "2025-05-20 14:31:45",
        objectType: "Person in Restricted Area",
        confidence: 76,
        source: "CAM 03 – Perimeter West",
        status: "Under Review",
        statusKey: "under-review",
        severity: "warning",
    },
    {
        id: "ALT-2025-0520-0126",
        detectedAt: "2025-05-20 14:30:58",
        objectType: "Motion in Low-Visibility Area",
        confidence: 64,
        source: "CAM 02 – Storage Wing",
        status: "Under Review",
        statusKey: "under-review",
        severity: "caution",
    },
    {
        id: "ALT-2025-0520-0125",
        detectedAt: "2025-05-20 14:29:32",
        objectType: "Person Detected",
        confidence: 92,
        source: "CAM 01 – Main Corridor",
        status: "Verified",
        statusKey: "verified",
        severity: "success",
    },
    {
        id: "ALT-2025-0520-0124",
        detectedAt: "2025-05-20 14:28:11",
        objectType: "Animal Detected",
        confidence: 58,
        source: "CAM 04 – Loading Dock",
        status: "False Positive",
        statusKey: "false-positive",
        severity: "neutral",
    },
    {
        id: "ALT-2025-0520-0123",
        detectedAt: "2025-05-20 14:27:42",
        objectType: "Loitering Detected",
        confidence: 71,
        source: "CAM 03 – Perimeter West",
        status: "Under Review",
        statusKey: "under-review",
        severity: "warning",
    },
    {
        id: "ALT-2025-0520-0122",
        detectedAt: "2025-05-20 14:26:05",
        objectType: "Package Detected",
        confidence: 85,
        source: "CAM 02 – Storage Wing",
        status: "Verified",
        statusKey: "verified",
        severity: "success",
    },
    {
        id: "ALT-2025-0520-0121",
        detectedAt: "2025-05-20 14:24:18",
        objectType: "Reflection / Glare",
        confidence: 41,
        source: "CAM 01 – Main Corridor",
        status: "False Positive",
        statusKey: "false-positive",
        severity: "neutral",
    },
    {
        id: "ALT-2025-0520-0120",
        detectedAt: "2025-05-20 14:23:06",
        objectType: "Firearm-like Object",
        confidence: 91,
        source: "CAM 01 – Main Corridor",
        status: "Pending",
        statusKey: "pending",
        severity: "critical",
    },
    {
        id: "ALT-2025-0520-0119",
        detectedAt: "2025-05-20 14:21:54",
        objectType: "Motion in Low-Visibility Area",
        confidence: 62,
        source: "CAM 04 – Loading Dock",
        status: "Under Review",
        statusKey: "under-review",
        severity: "caution",
    },
];

const MOCK_ALERT_TOTAL = 128;

function padDatePart(value) {
    return String(value).padStart(
        2,
        "0"
    );
}

function formatMockDetectedAt(date) {
    return (
        `${date.getUTCFullYear()}-` +
        `${padDatePart(
            date.getUTCMonth() + 1
        )}-` +
        `${padDatePart(
            date.getUTCDate()
        )} ` +
        `${padDatePart(
            date.getUTCHours()
        )}:` +
        `${padDatePart(
            date.getUTCMinutes()
        )}:` +
        `${padDatePart(
            date.getUTCSeconds()
        )}`
    );
}

function createMockAlertRecords(
    baseRecords,
    totalRecords
) {
    const firstDetectedAt =
        Date.UTC(
            2025,
            4,
            20,
            14,
            32,
            10
        );

    return Array.from(
        {
            length: totalRecords,
        },
        (_, index) => {
            if (
                index <
                baseRecords.length
            ) {
                return {
                    ...baseRecords[index],
                };
            }

            const template =
                baseRecords[
                    index %
                    baseRecords.length
                ];

            const alertNumber =
                totalRecords - index;

            const detectedAt =
                new Date(
                    firstDetectedAt -
                    index *
                    75 *
                    1000
                );

            return {
                ...template,

                id:
                    "ALT-2025-0520-" +
                    String(
                        alertNumber
                    ).padStart(
                        4,
                        "0"
                    ),

                detectedAt:
                    formatMockDetectedAt(
                        detectedAt
                    ),
            };
        }
    );
}

const alertRecords =
    createMockAlertRecords(
        baseAlertRecords,
        MOCK_ALERT_TOTAL
    );
function renderAlertsSummary(records) {
    const summaryElements = document.querySelectorAll(
        "[data-alert-summary]"
    );

    summaryElements.forEach((element) => {
        const summaryKey = element.dataset.alertSummary;

        const count = summaryKey === "total"
            ? records.length
            : records.filter(
                (record) => record.statusKey === summaryKey
            ).length;

        element.textContent = String(count);
    });
}

renderAlertsSummary(alertRecords);
const alertsTableBody =
    document.querySelector(
        "[data-alerts-table-body]"
    );

const severitySymbols = {
    critical: "!",
    warning: "!",
    caution: "!",
    success: "✓",
    neutral: "×",
};

const severityLabels = {
    critical: "Critical alert",
    warning: "Warning alert",
    caution: "Caution alert",
    success: "Verified alert",
    neutral: "Informational alert",
};

function createElement(
    tagName,
    className,
    textContent
) {
    const element =
        document.createElement(tagName);

    if (className) {
        element.className = className;
    }

    if (textContent !== undefined) {
        element.textContent = textContent;
    }

    return element;
}

function createTableCell(
    content,
    className = ""
) {
    const cell =
        createElement(
            "td",
            className
        );

    if (content instanceof Node) {
        cell.append(content);
    } else {
        cell.textContent =
            String(content);
    }

    return cell;
}

function createSeverityIcon(record) {
    const icon =
        createElement(
            "span",
            "alerts-row-severity",
            severitySymbols[
                record.severity
            ]
        );

    icon.dataset.severity =
        record.severity;

    icon.setAttribute(
        "role",
        "img"
    );

    icon.setAttribute(
        "aria-label",
        severityLabels[
            record.severity
        ]
    );

    return icon;
}

const objectTypeIconShapes = {
    "Firearm-like Object": `
        <path d="M3 8h11l4 3v3h-6l-1 6H7l1-6H3Z"></path>
        <path d="M14 8v3"></path>
        <path d="M8 14h4"></path>
    `,

    "Person in Restricted Area": `
        <circle cx="12" cy="7" r="3"></circle>
        <path d="M5.5 21a6.5 6.5 0 0 1 13 0"></path>
        <path d="M5 5l14 14"></path>
    `,

    "Motion in Low-Visibility Area": `
        <circle cx="12" cy="5" r="2"></circle>
        <path d="M9 22l3-7 2 2 2 5"></path>
        <path d="M6 12l3-4 4 2 3 3 3-1"></path>
    `,

    "Person Detected": `
        <circle cx="12" cy="7" r="3"></circle>
        <path d="M5 21a7 7 0 0 1 14 0"></path>
    `,

    "Animal Detected": `
        <circle cx="7" cy="8" r="2"></circle>
        <circle cx="17" cy="8" r="2"></circle>
        <circle cx="5" cy="13" r="2"></circle>
        <circle cx="19" cy="13" r="2"></circle>
        <path d="M12 13c-3 0-5 2.2-5 4.5A3.5 3.5 0 0 0 10.5 21h3a3.5 3.5 0 0 0 3.5-3.5C17 15.2 15 13 12 13Z"></path>
    `,

    "Loitering Detected": `
        <circle cx="12" cy="12" r="9"></circle>
        <path d="M12 7v5l3 2"></path>
    `,

    "Package Detected": `
        <path d="M3 8l9-5 9 5-9 5Z"></path>
        <path d="M3 8v8l9 5 9-5V8"></path>
        <path d="M12 13v8"></path>
    `,

    "Reflection / Glare": `
        <path d="M12 3l1.2 3.3 3.3 1.2-3.3 1.2L12 12l-1.2-3.3-3.3-1.2 3.3-1.2Z"></path>
        <path d="M18 13l.8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8Z"></path>
        <path d="M6 14l.7 1.8 1.8.7-1.8.7L6 19l-.7-1.8-1.8-.7 1.8-.7Z"></path>
    `,

    default: `
        <circle cx="12" cy="12" r="9"></circle>
        <path d="M12 8v5"></path>
        <path d="M12 17h.01"></path>
    `,
};

function createObjectType(record) {
    const objectType =
        createElement(
            "div",
            "alerts-object-type"
        );

    const icon =
        createElement(
            "span",
            "alerts-object-icon"
        );

    const iconShape =
        objectTypeIconShapes[
            record.objectType
        ] ??
        objectTypeIconShapes.default;

    icon.innerHTML = `
        <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
        >
            ${iconShape}
        </svg>
    `;

    icon.dataset.severity =
        record.severity;

    icon.setAttribute(
        "aria-hidden",
        "true"
    );

    const label =
        createElement(
            "span",
            "alerts-object-label",
            record.objectType
        );

    objectType.append(
        icon,
        label
    );

    return objectType;
}

function createConfidence(record) {
    const confidence =
        createElement(
            "div",
            "alerts-confidence"
        );

    confidence.dataset.severity =
        record.severity;

    const value =
        createElement(
            "span",
            "alerts-confidence-value",
            `${record.confidence}%`
        );

    const track =
        createElement(
            "span",
            "alerts-confidence-track"
        );

    const bar =
        createElement(
            "span",
            "alerts-confidence-bar"
        );

    bar.style.width =
        `${record.confidence}%`;

    track.append(bar);

    confidence.append(
        value,
        track
    );

    return confidence;
}

function createStatusBadge(record) {
    const badge =
        createElement(
            "span",
            "alert-status-badge alerts-status-badge",
            record.status
        );

    badge.dataset.status =
        record.statusKey;

    return badge;
}

function createRowActions(record) {
    const actions =
        createElement(
            "div",
            "alerts-row-actions"
        );

    const detailsButton =
        createElement(
            "button",
            "alerts-details-button"
        );

    detailsButton.type = "button";

    detailsButton.dataset.alertId =
        record.id;

    const viewIcon =
        createElement(
            "span",
            "alerts-view-icon"
        );

    viewIcon.setAttribute(
        "aria-hidden",
        "true"
    );

    const detailsText =
        createElement(
            "span",
            "",
            "View Details"
        );

    detailsButton.append(
        viewIcon,
        detailsText
    );

    const menuButton =
        createElement(
            "button",
            "alerts-menu-button",
            "⋮"
        );

    menuButton.type = "button";

    menuButton.setAttribute(
        "aria-label",
        `More actions for ${record.id}`
    );

    menuButton.dataset.alertId =
        record.id;

    actions.append(
        detailsButton,
        menuButton
    );

    return actions;
}

function createAlertRow(record) {
    const row =
        document.createElement("tr");

    row.dataset.alertId =
        record.id;

    row.dataset.status =
        record.statusKey;

    row.dataset.severity =
        record.severity;

    row.append(
        createTableCell(
            createSeverityIcon(record),
            "alerts-severity-cell"
        ),

        createTableCell(
            record.id
        ),

        createTableCell(
            record.detectedAt
        ),

        createTableCell(
            createObjectType(record)
        ),

        createTableCell(
            createConfidence(record)
        ),

        createTableCell(
            record.source,
            "alerts-source-cell"
        ),

        createTableCell(
            createStatusBadge(record)
        ),

        createTableCell(
            createRowActions(record)
        )
    );

    return row;
}

function renderAlertRecords(records) {
    if (!alertsTableBody) {
        return;
    }

    const fragment =
        document.createDocumentFragment();

    records.forEach((record) => {
        fragment.append(
            createAlertRow(record)
        );
    });

    alertsTableBody.replaceChildren(
        fragment
    );
}

const alertsFilterForm =
    document.querySelector(
        "[data-alerts-filter-form]"
    );

const alertStatusFilter =
    document.querySelector(
        "#alert-status"
    );

const alertConfidenceFilter =
    document.querySelector(
        "#alert-confidence"
    );

const alertSearchInput =
    document.querySelector(
        "#alert-search"
    );

const resultsSummary =
    document.querySelector(
        "[data-results-summary]"
    );

const alertsPagination =
    document.querySelector(
        "[data-alerts-pagination]"
    );

const pageSizeSelect =
    document.querySelector(
        "[data-page-size]"
    );

let currentPage = 1;

let rowsPerPage =
    pageSizeSelect
        ? Number(
            pageSizeSelect.value
        )
        : 10;

let currentFilteredRecords =
    alertRecords;

let currentFiltersAreActive =
    false;

function getVisiblePageItems(
    totalPages
) {
    if (totalPages <= 7) {
        return Array.from(
            {
                length: totalPages,
            },
            (_, index) =>
                index + 1
        );
    }

    if (currentPage <= 4) {
        return [
            1,
            2,
            3,
            4,
            5,
            "ellipsis",
            totalPages,
        ];
    }

    if (
        currentPage >=
        totalPages - 3
    ) {
        return [
            1,
            "ellipsis",
            totalPages - 4,
            totalPages - 3,
            totalPages - 2,
            totalPages - 1,
            totalPages,
        ];
    }

    return [
        1,
        "ellipsis",
        currentPage - 1,
        currentPage,
        currentPage + 1,
        "ellipsis",
        totalPages,
    ];
}

function createPageButton(
    pageNumber
) {
    const button =
        createElement(
            "button",
"pagination-button alerts-page-button",
            String(pageNumber)
        );

    button.type = "button";

    button.dataset.page =
        String(pageNumber);

    if (
        pageNumber ===
        currentPage
    ) {
        button.setAttribute(
            "aria-current",
            "page"
        );
    }

    return button;
}

function createPageArrow(
    direction,
    disabled
) {
    const isPrevious =
        direction === "previous";

    const button =
        createElement(
            "button",
            "pagination-button pagination-arrow alerts-page-button alerts-page-arrow",
            isPrevious
                ? "‹"
                : "›"
        );

    button.type = "button";
    button.disabled = disabled;

    button.setAttribute(
        "aria-label",
        isPrevious
            ? "Previous page"
            : "Next page"
    );

    button.setAttribute(
        isPrevious
            ? "data-page-previous"
            : "data-page-next",
        ""
    );

    return button;
}

function createPageEllipsis() {
    const ellipsis =
        createElement(
            "span",
            "pagination-ellipsis alerts-page-ellipsis",
            "…"
        );

    ellipsis.setAttribute(
        "aria-hidden",
        "true"
    );

    return ellipsis;
}

function renderPagination(
    totalPages
) {
    if (!alertsPagination) {
        return;
    }

    const fragment =
        document
            .createDocumentFragment();

    fragment.append(
        createPageArrow(
            "previous",
            currentPage === 1
        )
    );

    const pageItems =
        getVisiblePageItems(
            totalPages
        );

    pageItems.forEach((item) => {
        if (item === "ellipsis") {
            fragment.append(
                createPageEllipsis()
            );

            return;
        }

        fragment.append(
            createPageButton(item)
        );
    });

    fragment.append(
        createPageArrow(
            "next",
            currentPage === totalPages
        )
    );

    alertsPagination.replaceChildren(
        fragment
    );
}

function matchesConfidence(
    record,
    selectedConfidence
) {
    if (!selectedConfidence) {
        return true;
    }

    if (
        selectedConfidence ===
        "high"
    ) {
        return (
            record.confidence >= 80
        );
    }

    if (
        selectedConfidence ===
        "medium"
    ) {
        return (
            record.confidence >= 60 &&
            record.confidence < 80
        );
    }

    if (
        selectedConfidence ===
        "low"
    ) {
        return (
            record.confidence < 60
        );
    }

    return true;
}

function matchesSearch(
    record,
    searchValue
) {
    if (!searchValue) {
        return true;
    }

    const searchableValues = [
        record.id,
        record.detectedAt,
        record.objectType,
        record.source,
        record.status,
    ];

    return searchableValues.some(
        (value) => {
            return value
                .toLowerCase()
                .includes(searchValue);
        }
    );
}

function updateResultsSummary(
    totalRecords,
    startIndex,
    visibleCount,
    filtersAreActive
) {
    if (!resultsSummary) {
        return;
    }

    if (totalRecords === 0) {
        resultsSummary.textContent =
            "No matching alerts";

        return;
    }

    const firstVisibleRecord =
        startIndex + 1;

    const lastVisibleRecord =
        startIndex + visibleCount;

    const resultLabel =
        filtersAreActive
            ? "matching alerts"
            : "alerts";

    resultsSummary.textContent =
        `Showing ${firstVisibleRecord} ` +
        `to ${lastVisibleRecord} ` +
        `of ${totalRecords} ` +
        resultLabel;
}

function renderAlertPage(
    records,
    filtersAreActive
) {
    currentFilteredRecords =
        records;

    currentFiltersAreActive =
        filtersAreActive;

    const totalPages =
        Math.max(
            1,
            Math.ceil(
                records.length /
                rowsPerPage
            )
        );

    currentPage =
        Math.min(
            currentPage,
            totalPages
        );

    const startIndex =
        (
            currentPage - 1
        ) * rowsPerPage;

    const pageRecords =
        records.slice(
            startIndex,
            startIndex +
                rowsPerPage
        );

    renderAlertRecords(
        pageRecords
    );

    updateResultsSummary(
        records.length,
        startIndex,
        pageRecords.length,
        filtersAreActive
    );

    renderPagination(
        totalPages
    );
}

function applyAlertFilters() {
    const selectedStatus =
        alertStatusFilter
            ? alertStatusFilter.value
            : "";

    const selectedConfidence =
        alertConfidenceFilter
            ? alertConfidenceFilter.value
            : "";

    const searchValue =
        alertSearchInput
            ? alertSearchInput.value
                .trim()
                .toLowerCase()
            : "";

    const filteredRecords =
        alertRecords.filter(
            (record) => {
                const statusMatches =
                    !selectedStatus ||
                    record.statusKey ===
                        selectedStatus;

                const confidenceMatches =
                    matchesConfidence(
                        record,
                        selectedConfidence
                    );

                const searchMatches =
                    matchesSearch(
                        record,
                        searchValue
                    );

                return (
                    statusMatches &&
                    confidenceMatches &&
                    searchMatches
                );
            }
        );

    const filtersAreActive =
        Boolean(
            selectedStatus ||
            selectedConfidence ||
            searchValue
        );

    currentPage = 1;

    renderAlertPage(
        filteredRecords,
        filtersAreActive
    );
}

if (alertStatusFilter) {
    alertStatusFilter.addEventListener(
        "change",
        applyAlertFilters
    );
}

if (alertConfidenceFilter) {
    alertConfidenceFilter
        .addEventListener(
            "change",
            applyAlertFilters
        );
}

if (alertSearchInput) {
    alertSearchInput.addEventListener(
        "input",
        applyAlertFilters
    );
}

if (alertsFilterForm) {
    alertsFilterForm.addEventListener("submit", (event) => {
        event.preventDefault();
        applyAlertFilters();
    });

    alertsFilterForm.addEventListener("reset", () => {
        setTimeout(applyAlertFilters, 0);
    });
}

if (alertsPagination) {
    alertsPagination.addEventListener(
        "click",
        (event) => {
            const clickedElement =
                event.target
                    instanceof Element
                    ? event.target
                    : null;

            if (!clickedElement) {
                return;
            }

            const pageButton =
                clickedElement.closest(
                    "[data-page]"
                );

            if (pageButton) {
                currentPage =
                    Number(
                        pageButton
                            .dataset
                            .page
                    );

                renderAlertPage(
                    currentFilteredRecords,
                    currentFiltersAreActive
                );

                return;
            }

            const previousButton =
                clickedElement.closest(
                    "[data-page-previous]"
                );

            if (
                previousButton &&
                currentPage > 1
            ) {
                currentPage -= 1;

                renderAlertPage(
                    currentFilteredRecords,
                    currentFiltersAreActive
                );

                return;
            }

            const nextButton =
                clickedElement.closest(
                    "[data-page-next]"
                );

            if (!nextButton) {
                return;
            }

            const totalPages =
                Math.max(
                    1,
                    Math.ceil(
                        currentFilteredRecords
                            .length /
                        rowsPerPage
                    )
                );

            if (
                currentPage <
                totalPages
            ) {
                currentPage += 1;

                renderAlertPage(
                    currentFilteredRecords,
                    currentFiltersAreActive
                );
            }
        }
    );
}

if (pageSizeSelect) {
    pageSizeSelect.addEventListener(
        "change",
        () => {
            rowsPerPage =
                Number(
                    pageSizeSelect.value
                );

            currentPage = 1;

            renderAlertPage(
                currentFilteredRecords,
                currentFiltersAreActive
            );
        }
    );
}
const alertsExportButton =
    document.querySelector(
        "[data-alerts-export]"
    )
    ||
    document.querySelector(
        ".alerts-export-button"
    );
    function escapeCsvValue(value) {
    const escapedValue =
        String(value ?? "")
            .replace(
                /"/g,
                '""'
            );

    return `"${escapedValue}"`;
}

function createAlertsCsv(records) {
    const headers = [
        "Alert ID",
        "Time Detected",
        "Object Type",
        "Confidence",
        "Camera / Source",
        "Status",
        "Severity",
    ];

    const dataRows =
        records.map((record) => {
            return [
                record.id,
                record.detectedAt,
                record.objectType,
                `${record.confidence}%`,
                record.source,
                record.status,
                record.severity,
            ];
        });

    return [
        headers,
        ...dataRows,
    ]
        .map((row) => {
            return row
                .map(escapeCsvValue)
                .join(",");
        })
        .join("\r\n");
}

function exportAlertsToCsv() {
    if (
        currentFilteredRecords.length === 0
    ) {
        return;
    }

    const csvContent =
        createAlertsCsv(
            currentFilteredRecords
        );

    const csvFile =
        new Blob(
            [
                "\uFEFF",
                csvContent,
            ],
            {
                type:
                    "text/csv;charset=utf-8",
            }
        );

    const fileUrl =
        URL.createObjectURL(csvFile);

    const downloadLink =
        document.createElement("a");

    const currentDate =
        new Date()
            .toISOString()
            .slice(0, 10);

    downloadLink.href =
        fileUrl;

    downloadLink.download =
        `aegiron-alerts-${currentDate}.csv`;

    downloadLink.hidden = true;

    document.body.append(
        downloadLink
    );

    downloadLink.click();
    downloadLink.remove();

    setTimeout(
        () => {
            URL.revokeObjectURL(
                fileUrl
            );
        },
        1000
    );
}
if (alertsExportButton) {
    alertsExportButton.addEventListener(
        "click",
        exportAlertsToCsv
        
    ) ;
}
    else {
    console.error(
        "Export button was not found"
    );
    
}





applyAlertFilters();
if (alertsTableBody) {
    alertsTableBody.addEventListener(
        "click",
        (event) => {
            const clickedElement =
                event.target instanceof Element
                    ? event.target
                    : null;

            if (!clickedElement) {
                return;
            }

            const detailsButton =
                clickedElement.closest(
                    ".alerts-details-button"
                );

            if (!detailsButton) {
                return;
            }

            const alertId =
                detailsButton.dataset.alertId;

            if (!alertId) {
                return;
            }

            const detailsPageUrl =
                new URL(
                    "detection-details.html",
                    window.location.href
                );

            detailsPageUrl.searchParams.set(
                "alertId",
                alertId
            );

            window.location.href =
                detailsPageUrl.href;
        }
    );
}