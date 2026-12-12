import Image from "next/image";
import logo from "./mailpilot-logo.png";

export function Brand() {
  return (
    <span className="brand">
      <Image className="brand-art" src={logo} alt="MailPilot" sizes="170px" loading="eager" />
    </span>
  );
}
