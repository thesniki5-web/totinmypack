(function () {
  "use strict";
  var box = document.querySelector(".share-video");
  var facade = box && box.querySelector(".share-facade");
  if (!box || !facade) return;
  facade.addEventListener("click", function () {
    var id = box.getAttribute("data-video-id");
    var title = box.getAttribute("data-video-title") || "YouTube video";
    var iframe = document.createElement("iframe");
    iframe.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?autoplay=1&rel=0";
    iframe.title = title;
    iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    iframe.allowFullscreen = true;
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    box.replaceChildren(iframe);
    iframe.focus();
  });
})();
