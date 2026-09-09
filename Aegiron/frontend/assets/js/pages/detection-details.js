const detectionAlertIdElement =
    document.querySelector(
        "[data-detection-alert-id]"
    );

const pageParameters =
    new URLSearchParams(
        window.location.search
    );

const selectedAlertId =
    pageParameters.get(
        "alertId"
    );

if (detectionAlertIdElement) {
    detectionAlertIdElement.textContent =
        selectedAlertId ||
        "Alert ID unavailable";
}