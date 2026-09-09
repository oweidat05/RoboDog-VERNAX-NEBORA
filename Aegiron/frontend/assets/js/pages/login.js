const passwordInput = document.getElementById("operator-password")
const passwordToggle = document.querySelector(".password-toggle");
const passwordToggleIcon = document.querySelector(".password-toggle-icon");
const loginForm = document.getElementById("operator-login-form");




function togglePasswordVisibility(){
const isPasswordHidden = passwordInput.type === "password";
if (isPasswordHidden){
    passwordInput.type= "text";
    passwordToggleIcon.src = "assets/icons/login/eye-off.svg";
    passwordToggle.setAttribute("aria-label", "Hide password");
} else{
    passwordInput.type= "password";
    passwordToggleIcon.src = "assets/icons/login/eye.svg";
    passwordToggle.setAttribute("aria-label", "Show password");
}

}
function handleLoginSubmit(event) {
    event.preventDefault();
    
}
loginForm.addEventListener("submit",handleLoginSubmit);
passwordToggle.addEventListener("click",togglePasswordVisibility);
