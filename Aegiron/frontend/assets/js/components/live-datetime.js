
    function updateLiveDateTime() {
    const now = new Date();
    const liveDateTimeElements =
    document.querySelectorAll(
        "[data-live-datetime]"
    );
    const formattedTime = now.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
    });

    const formattedDate = now.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
    });

    const formattedFullDate =
        now.toLocaleDateString("en-CA");

    liveDateTimeElements.forEach((element) => {
        const type = element.dataset.liveDatetime;

       if (type === "time") {
    element.textContent = formattedTime;
    element.dateTime = formattedTime;
} else if (type === "date") {
    element.textContent = formattedDate;
    element.dateTime = formattedFullDate;
} else if (type === "full") {
    element.textContent =
        `${formattedFullDate} ${formattedTime}`;

    element.dateTime =
        `${formattedFullDate}T${formattedTime}`;
}
    });
}
updateLiveDateTime();
document.addEventListener(
    "component:loaded",
    (event) => {
        if (
            event.detail &&
            event.detail.name === "system-meta"
        ) {
            updateLiveDateTime();
        }
    }
);
setInterval(
    updateLiveDateTime,
    1000
);