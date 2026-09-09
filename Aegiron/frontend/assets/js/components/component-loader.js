const componentContainers =
    document.querySelectorAll(
        "[data-component-src]"
    );

async function loadComponent(container) {
    const componentSource =
        container.dataset.componentSrc;

    const componentName =
        container.dataset.componentName;

    try {
        const response =
            await fetch(componentSource);

        if (!response.ok) {
            throw new Error(
                `Component request failed: ${response.status}`
            );
        }

        const componentMarkup =
            await response.text();

        container.innerHTML =
            componentMarkup;

        container.dispatchEvent(
            new CustomEvent(
                "component:loaded",
                {
                    bubbles: true,
                    detail: {
                        name: componentName
                    }
                }
            )
        );
    } catch (error) {
        console.error(
            `Unable to load component: ${componentSource}`,
            error
        );
    }
}

componentContainers.forEach(
    (container) => {
        loadComponent(container);
    }
);